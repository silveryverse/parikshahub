import {endpoints} from './runtime.mjs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile,writeFile,appendFile,statfs,mkdir} from 'node:fs/promises';
import {S3Client,HeadObjectCommand} from '@aws-sdk/client-s3';
const seed=process.argv[2]??Date.now().toString();assert.match(seed,/^[a-zA-Z0-9-]+$/);
const docker=args=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const sql=q=>docker(['compose','exec','-T','postgres','psql','-U','pariksha','-d','exams','-tAc',q]);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const storage=new S3Client({region:'us-east-1',endpoint:process.env.CARD_S3_URL??'http://localhost:8334',forcePathStyle:true,credentials:{accessKeyId:'pariksha',secretAccessKey:'local-development-only'}});
const fault='card-scale-fault-'+seed,workers=new Set();let state;const start=performance.now();
function remove(name){try{docker(['rm','-f',name]);}catch{}workers.delete(name);}
function worker(name,extra=[]){remove(name);docker(['compose','run','-d','--no-deps','--name',name,'-e',`CARD_RUN_ID=${state.runId}`,'-e','CARD_BATCH_SIZE=40','-e','CARD_CONCURRENCY=4',...extra,'card-worker']);workers.add(name);}
try{
 docker(['compose','stop','card-worker','card-urgent-worker']);
 if(!process.env.CARD_RESUME)execFileSync(process.execPath,['tools/card-scale-prepare.mjs',seed],{stdio:'inherit'});
 state=JSON.parse(await readFile('tmp/card-scale-state.json','utf8'));assert.match(state.runId,/^[a-f0-9-]{36}$/);assert.equal(state.preparedProfiles,state.expected);assert.equal(state.expected,900000);
 await mkdir('tmp/cards',{recursive:true});
 const count=()=>JSON.parse(sql(`SELECT json_build_object('ready',count(*) FILTER(WHERE status='ready'),'queued',count(*) FILTER(WHERE status='queued'),'failed',count(*) FILTER(WHERE status='failed'),'total',count(*)) FROM admit_cards WHERE run_id='${state.runId}'`));
 let current=count();assert.equal(Number(current.total),state.expected);if(Number(current.ready)===state.expected)assert.ok(state.crashInjectedAt,'Full-scale crash evidence is required');
 if(Number(current.ready)<state.expected){
  if(!state.crashInjectedAt)worker(fault,['-e','CARD_TEST_PAUSE_MS=60000','-e','CARD_TEST_PAUSE_FILE=/tmp/card-pause']);
  for(let i=1;i<=(state.crashInjectedAt?4:3);i++)worker(`card-scale-bulk-${seed}-${i}`);
  let lastReady=Number(current.ready),lastAt=performance.now();
  while(Number(current.ready)<state.expected){
   assert.equal(Number(current.failed),0,'Failed cards must be resolved');
   if(process.platform==='win32')for(const drive of ['C:\\','D:\\']){const disk=await statfs(drive);if(disk.bavail*disk.bsize<2*1024**3)throw Error(`${drive} below 2 GiB reserve; workers stopped safely`);}
   if(!state.crashInjectedAt&&Number(current.ready)>=state.expected/2){
    docker(['exec',fault,'touch','/tmp/card-pause']);let marker;
    for(let i=0;i<120;i++){const line=docker(['logs','--tail','100',fault]).split('\n').find(s=>s.includes('"message":"card-test-paused-after-upload"'));if(line){marker=JSON.parse(line);break;}await sleep(500);}
    assert.ok(marker,'Fault worker must pause after acknowledged object upload');assert.equal(sql(`SELECT status FROM admit_cards WHERE id='${marker.cardId}'`),'queued');
    await storage.send(new HeadObjectCommand({Bucket:'admit-cards',Key:`${state.runId}/${marker.cardId}.pdf`}));
    assert.equal((await(await fetch(endpoints.exams+'/api/cards/verify/'+marker.cardId)).json()).valid,false);
    docker(['kill',fault]);remove(fault);state.crashInjectedAt=new Date().toISOString();state.crashCardId=marker.cardId;state.crashReadyCount=Number(current.ready);await writeFile('tmp/card-scale-state.json',JSON.stringify(state,null,2));
    worker(`card-scale-bulk-${seed}-4`);console.log('SIGKILL injected after object upload at',state.crashReadyCount,'ready cards');
   }
   const now=performance.now(),progress={runId:state.runId,...current,elapsedSeconds:Math.round((now-start)/1000),recentCardsPerSecond:Math.round((Number(current.ready)-lastReady)/Math.max(1,(now-lastAt)/1000)),at:new Date().toISOString()};console.log(JSON.stringify(progress));await appendFile('tmp/cards/full-progress.ndjson',JSON.stringify(progress)+'\n');lastAt=now;lastReady=Number(current.ready);
   if(now-start>4*3600000)throw Error('Full card scenario exceeded four hours');await sleep(30000);current=count();
  }
 }
 assert.ok(state.crashInjectedAt);for(const name of [...workers])remove(name);
 console.log('All 900000 records ready; checking completeness, uniqueness and five PDF samples');
 execFileSync(process.execPath,['tools/card-scale-audit.mjs'],{stdio:'inherit'});
 const sample=JSON.parse(await readFile('tmp/cards/full-sample.json','utf8'));
 if(process.env.DOCKER_RUNNER==='1')execFileSync(process.execPath,['tools/verify-card-pdf.mjs','tmp/cards/full-sample.pdf',sample.verificationUrl],{stdio:'inherit'});else docker(['compose','run','--rm','--no-deps','--entrypoint','node','scenarios','tools/verify-card-pdf.mjs','tmp/cards/full-sample.pdf',sample.verificationUrl]);
 const evidence=JSON.parse(await readFile('tmp/cards/full-evidence.json','utf8'));evidence.renderedQrVerified=true;evidence.crashReadyCount=state.crashReadyCount;evidence.crashCardId=state.crashCardId;
 assert.equal(sql(`SELECT status FROM admit_cards WHERE id='${state.crashCardId}'`),'ready');
 await writeFile('tmp/cards/full-evidence.json',JSON.stringify(evidence,null,2));await writeFile('docs/card-scale-evidence.json',JSON.stringify(evidence,null,2));
 console.log('PASS full scenario 4: 900000 cards; mid-run SIGKILL; no missing/duplicate records; five PDF samples and rendered QR verified');
}finally{for(const name of [...workers])remove(name);storage.destroy();}
