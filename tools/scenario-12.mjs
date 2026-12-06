import {endpoints} from './runtime.mjs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
const docker=args=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const sql=(database,q)=>docker(['compose','exec','-T','postgres','psql','-U','pariksha','-d',database,'-tAc',q]);
async function api(port,path,body,status=200,token='local-demo-token'){const r=await fetch(({3001:endpoints.applications,3002:endpoints.exams,3003:endpoints.scoring,3004:endpoints.publication})[port]+'/api'+path,{method:body===undefined?'GET':'POST',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});assert.equal(r.status,status,await r.clone().text());return r.headers.get('content-type')?.includes('application/json')?r.json():r.text();}
const pub=(path,body,status)=>api(3004,path,body,status);
async function eventually(check){for(let i=0;i<300;i++){if(await check())return;await new Promise(r=>setTimeout(r,200));}throw Error('Publication timed out');}
const seed=process.argv[2] ?? Date.now().toString();assert.match(seed,/^[a-zA-Z0-9-]+$/);
const output=execFileSync(process.execPath,['tools/scenario-10.mjs','pub-'+seed],{encoding:'utf8'});const ids=output.match(/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/g);const [provisional,finalRun]=ids;const examId='score-pub-'+seed;const releaseAt='2030-01-01T10:00:00.000Z';
let stopped=false;
try{
 await pub('/publication-clock',{now:'2030-01-01T09:59:59.000Z'});await pub('/publications',{examId,runId:finalRun,releaseAt:'2030-01-01T09:59:58.000Z',reason:'Past schedule'},409);
 const rejected=await pub('/publications',{examId,runId:provisional,releaseAt,reason:'Must reject provisional keys'},202);await eventually(async()=> (await pub('/publications/'+rejected.id)).status==='rejected');
 const missingDates=await pub('/publications',{examId,runId:finalRun,releaseAt,reason:'Must reject missing demographic data'},202);await eventually(async()=> (await pub('/publications/'+missingDates.id)).status==='rejected');
 await api(3003,'/scoring/candidates',{examId,candidates:Array.from({length:9},(_,i)=>({candidateId:`s${Math.floor(i/3)+1}-c${i%3}`,dateOfBirth:`199${Math.floor(i/3)}-01-01`}))});
 const publication=await pub('/publications',{examId,runId:finalRun,releaseAt,reason:'Final results'},202);await eventually(async()=> (await pub('/publications/'+publication.id)).status==='ready');
 assert.equal(sql('publication',`SELECT count(*) FROM result_rows WHERE publication_id='${publication.id}'`),'9');
 await api(3003,'/keys',{examId,sitting:'1',questions:Array.from({length:150},()=>({accepted:['A'],dropped:false})),final:true,reason:'Must block edits to sealed exam'},409);
 await api(3003,'/scans/batches',{batchId:'late-'+seed,hubId:'late-hub',sheets:[{examId,sitting:'1',candidateId:'late-candidate',checksum:'0'.repeat(64),bytes:10,chunks:1}]},409);
 sql('scoring',`UPDATE outbox SET published_at=NULL WHERE body->>'aggregateId'='${publication.id}' AND body->>'eventType' IN ('PublicationSnapshotChunk','PublicationSnapshotManifest')`);
 await eventually(()=>sql('scoring',`SELECT count(*) FROM outbox WHERE body->>'aggregateId'='${publication.id}' AND published_at IS NULL`)==='0');
 docker(['compose','stop','publication-worker']);
 try{const late=await pub('/publications',{examId,runId:finalRun,releaseAt:'2030-01-01T10:01:00.000Z',reason:'Missed preparation deadline'},202);await eventually(()=>sql('scoring',`SELECT count(*) FROM publication_exports WHERE publication_id='${late.id}'`)==='1');await pub('/publication-clock',{now:'2030-01-01T10:02:00.000Z'});docker(['compose','start','publication-worker']);await eventually(async()=> (await pub('/publications/'+late.id)).status==='rejected');assert.equal((await pub('/publications/'+late.id)).error,'Missed preparation deadline');}finally{docker(['compose','start','publication-worker']);await pub('/publication-clock',{now:'2030-01-01T09:59:59.000Z'});}
 const access=[];for(let i=0;i<9;i++){const candidateId=`s${Math.floor(i/3)+1}-c${i%3}`;access.push({candidateId,...await pub('/result-access',{examId,candidateId})});}
 await Promise.all(access.map(a=>api(3004,`/results/${examId}/${a.candidateId}`,undefined,404,a.token)));
 const {token}=await pub('/result-access',{examId,candidateId:'s1-c0'});
 await api(3004,`/results/${examId}/s1-c0`,undefined,404,token);
 await pub('/publication-clock',{now:'2030-01-01T09:59:59.999Z'});await api(3004,`/results/${examId}/s1-c0`,undefined,404,token);
 docker(['compose','stop','scoring','scoring-worker','scoring-outbox']);stopped=true;
 await pub('/publication-clock',{now:releaseAt});const result=await api(3004,`/results/${examId}/s1-c0`,undefined,200,token);assert.equal(result.id,publication.id);assert.equal(result.revision,publication.revision);assert.ok(result.body.rank>0);assert.equal(result.body.questionQuarters.length,150);
 await Promise.all(access.map(a=>api(3004,`/results/${examId}/${a.candidateId}`,undefined,200,a.token)));
 await api(3004,`/results/${examId}/s1-c1`,undefined,401,token);
 await mkdir('tmp',{recursive:true});await writeFile('tmp/publication-fixture.json',JSON.stringify({examId,candidateId:'s1-c0',token,publicationId:publication.id}));
 console.log(execFileSync(process.execPath,['tools/result-load.mjs'],{encoding:'utf8'}).trim());
 // A hot cache must never bypass a backwards test-clock change or candidate scope.
 await pub('/publication-clock',{now:'2030-01-01T09:59:59.999Z'});await api(3004,`/results/${examId}/s1-c0`,undefined,404,token);await pub('/publication-clock',{now:releaseAt});
 await pub('/result-cache/clear',{});const beforeCache=await pub('/result-cache/status');await api(3004,`/results/${examId}/s1-c0`,undefined,200,token);const afterCache=await pub('/result-cache/status');assert.ok(afterCache.redisHits>beforeCache.redisHits,'shared Redis result must be reusable');
 docker(['compose','stop','redis']);try{await pub('/result-cache/clear',{});const beforeFallback=await pub('/result-cache/status');await api(3004,`/results/${examId}/s1-c1`,undefined,200,access.find(a=>a.candidateId==='s1-c1').token);const afterFallback=await pub('/result-cache/status');assert.ok(afterFallback.databaseReads>beforeFallback.databaseReads,'cold Redis outage must fall back to owned database');}finally{docker(['compose','start','redis']);}
 assert.equal(sql('publication',`SELECT count(*) FROM outbox WHERE body->>'eventType'='PublicationPrepared' AND body->>'aggregateId'='${publication.id}'`),'1');
 console.log('PASS final-key and DOB gates, exact release boundary, scoped candidate access, independent lookups with scoring stopped',publication.id);
}finally{if(stopped)docker(['compose','start','scoring','scoring-worker','scoring-outbox']);await pub('/publication-clock',{now:null});}




