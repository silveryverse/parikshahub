import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile,writeFile,appendFile,statfs,mkdir} from 'node:fs/promises';
import {S3Client,HeadObjectCommand} from '@aws-sdk/client-s3';
const seed=process.argv[2] ?? Date.now().toString();assert.match(seed,/^[a-zA-Z0-9-]+$/);
const docker=args=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();const sql=q=>docker(['compose','exec','-T','postgres','psql','-U','pariksha','-d','exams','-tAc',q]);const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const storage=new S3Client({region:'us-east-1',endpoint:'http://localhost:8334',forcePathStyle:true,credentials:{accessKeyId:'pariksha',secretAccessKey:'local-development-only'}});
const fault='card-scale-fault-'+seed;let state,complete=false;const start=performance.now();
try{
 docker(['compose','stop','card-worker','card-urgent-worker']);
 if(!process.env.CARD_RESUME)execFileSync(process.execPath,['tools/card-scale-prepare.mjs'],{stdio:'inherit'});
 state=JSON.parse(await readFile('tmp/card-scale-state.json','utf8'));assert.equal(state.preparedProfiles,state.expected);assert.equal(state.expected,900000,'Full scenario requires 900000 candidates');
 await mkdir('tmp/cards',{recursive:true});
 const count=()=>JSON.parse(sql(`SELECT json_build_object('ready',count(*) FILTER(WHERE status='ready'),'queued',count(*) FILTER(WHERE status='queued'),'failed',count(*) FILTER(WHERE status='failed'),'total',count(*)) FROM admit_cards WHERE run_id='${state.runId}'`));
 let current=count();assert.equal(Number(current.total),state.expected);
 if(Number(current.ready)===state.expected)assert.ok(state.crashInjectedAt,'Completed fixture has no recorded full-scale crash; run a fresh scenario');
 if(Number(current.ready)<state.expected){
  if(!state.crashInjectedAt){docker(['compose','run','-d','--no-deps','--name',fault,'-e','CARD_TEST_PAUSE_MS=60000','-e','CARD_TEST_PAUSE_FILE=/tmp/card-pause','card-worker']);docker(['compose','up','-d','--scale','card-worker=3','card-worker']);}
  else docker(['compose','up','-d','--scale','card-worker=4','card-worker']);
  docker(['compose','start','card-urgent-worker']);let lastReady=Number(current.ready),lastAt=performance.now();
  while(Number(current.ready)<state.expected){
   assert.equal(Number(current.failed),0,'Failed cards must be resolved, not hidden');
   if(process.platform==='win32'){const disk=await statfs('C:\\');if(disk.bavail*disk.bsize<2*1024**3)throw Error('Docker drive below 2 GiB reserve; bulk workers stopped safely');}
   if(!state.crashInjectedAt&&Number(current.ready)>=Math.floor(state.expected/2)){
    docker(['exec',fault,'touch','/tmp/card-pause']);let marker;
    for(let i=0;i<120;i++){const logs=docker(['logs','--tail','100',fault]);const line=logs.split('\n').find(line=>line.includes('"message":"card-test-paused-after-upload"'));if(line){marker=JSON.parse(line);break;}await sleep(500);}
    assert.ok(marker,'Fault worker must pause after acknowledged upload');assert.equal(sql(`SELECT status FROM admit_cards WHERE id='${marker.cardId}'`),'queued');
    await storage.send(new HeadObjectCommand({Bucket:'admit-cards',Key:`${state.runId}/${marker.cardId}.pdf`}));
    assert.equal((await (await fetch(`http://localhost:3002/api/cards/verify/${marker.cardId}`)).json()).valid,false);
    docker(['kill',fault]);docker(['rm','-f',fault]);state.crashInjectedAt=new Date().toISOString();state.crashCardId=marker.cardId;state.crashReadyCount=Number(current.ready);await writeFile('tmp/card-scale-state.json',JSON.stringify(state,null,2));
    docker(['compose','up','-d','--scale','card-worker=4','card-worker']);console.log('Injected SIGKILL after S3 acknowledgement at',state.crashReadyCount,'ready cards');
   }
   const now=performance.now();const progress={phase:'generating',runId:state.runId,...current,elapsedSeconds:Math.round((now-start)/1000),recentCardsPerSecond:Math.round((Number(current.ready)-lastReady)/Math.max(1,(now-lastAt)/1000)),at:new Date().toISOString()};console.log(JSON.stringify(progress));await appendFile('tmp/cards/full-progress.ndjson',JSON.stringify(progress)+'\n');lastAt=now;lastReady=Number(current.ready);
   if(now-start>4*3600000)throw Error('Four-hour full card scenario timeout');await sleep(15000);current=count();
  }
 }
 assert.ok(state.crashInjectedAt,'Mid-run crash was not injected');
 docker(['compose','stop','card-worker']);console.log('All cards ready; checking database completeness and five PDF samples');
 execFileSync(process.execPath,['tools/card-scale-audit.mjs'],{stdio:'inherit'});
 const sample=JSON.parse(await readFile('tmp/cards/full-sample.json','utf8'));execFileSync(process.execPath,['tools/verify-card-pdf.mjs','tmp/cards/full-sample.pdf',sample.verificationUrl],{stdio:'inherit'});
 complete=true;console.log('PASS full scenario 4: 900000 ready records, mid-run SIGKILL, database checks and sampled PDF/QR verification');
}finally{try{docker(['rm','-f',fault]);}catch{}if(complete){docker(['compose','up','-d','--scale','card-worker=1','card-worker']);docker(['compose','start','card-urgent-worker']);}else{try{docker(['compose','stop','card-worker']);}catch{}}storage.destroy();}

