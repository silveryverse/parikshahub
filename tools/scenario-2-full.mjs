import {endpoints} from './runtime.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const docker=(args)=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const sql=(query)=>docker(['compose','exec','-T','postgres','psql','-U','pariksha','-d','exams','-tAc',query]);
async function api(path,body,status=200,method=body===undefined?'GET':'POST'){const r=await fetch(endpoints.exams+'/api'+path,{method,headers:{authorization:'Bearer local-demo-token','content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});assert.equal(r.status,status,await r.clone().text());return r.json();}
const count=Number(process.env.APPLICANTS ?? 900000);const seed=process.argv[2] ?? Date.now().toString();const examId='full-'+seed;const start=performance.now();
const capacities=Array.from({length:2700},(_,i)=>({id:String(i).padStart(5,'0'),district:String(Math.floor(i/6)%30),centre:String(Math.floor(i/6)),sitting:String(i%6),seats:400,groundFloor:80,scribes:40}));
const upload=await api('/allocation/uploads',{examId,expectedApplicants:count,capacities},201);
await api(`/allocation/uploads/${upload.id}/seal`,{},409);
for(let offset=0;offset<count;offset+=2000){const chunk=Array.from({length:Math.min(2000,count-offset)},(_,j)=>{const i=offset+j;return {id:String(i).padStart(7,'0'),appliedAt:i,preferences:[String(i%30),String((i+1)%30),String((i+2)%30)],groundFloor:i%20===0,scribe:i%50===0};});const path=`/allocation/uploads/${upload.id}/chunks/${offset/2000}`;await api(path,chunk,200,'PUT');if(offset===0){await api(path,chunk,200,'PUT');await api(path,[{...chunk[0],appliedAt:-1}],409,'PUT');}if(offset%100000===0)console.log('uploaded',offset+chunk.length);}
await api(`/allocation/uploads/${upload.id}/seal`,{});
const uploaded=performance.now();
docker(['compose','stop','exams-worker']);
const fault='allocation-fault-'+seed;
let run;
try{
 docker(['compose','run','-d','--no-deps','--name',fault,'-e','ALLOCATION_TEST_PAUSE_MS=60000','exams-worker']);
 run=await api('/allocation/runs',{snapshotId:upload.id},202);
 let checkpoint=false;for(let i=0;i<300;i++){if(docker(['logs',fault]).includes(`"message":"allocation-first-batch-written","runId":"${run.id}"`)){checkpoint=true;break;}await new Promise(r=>setTimeout(r,200));}assert.ok(checkpoint,'worker must reach uncommitted writes');
 assert.equal(sql(`SELECT count(*) FROM allocation_assignments WHERE run_id='${run.id}'`),'0');
 await api('/allocation/active/'+examId,undefined,404);
 docker(['kill',fault]);
}finally{try{docker(['rm','-f',fault]);}catch{}docker(['compose','start','exams-worker']);}
let state;for(let i=0;i<600;i++){state=await api('/allocation/runs/'+run.id);if(state.status!=='queued')break;await new Promise(r=>setTimeout(r,250));}assert.equal(state.status,'complete',JSON.stringify(state));
assert.equal(sql(`SELECT count(*) FROM allocation_assignments WHERE run_id='${run.id}'`),String(count));
const violations=sql(`SELECT count(*) FROM (SELECT capacity_id,count(*) AS seats,count(*) FILTER(WHERE ground_floor) AS ground,count(*) FILTER(WHERE scribe) AS scribes FROM allocation_assignments WHERE run_id='${run.id}' GROUP BY capacity_id HAVING count(*)>400 OR count(*) FILTER(WHERE ground_floor)>80 OR count(*) FILTER(WHERE scribe)>40) t`);assert.equal(violations,'0');
assert.equal(sql(`SELECT count(*) FROM outbox WHERE body->>'eventType'='AllocationActivated' AND body->>'aggregateId'='${run.id}'`),'1');
assert.equal(sql(`SELECT count(*) FROM allocation_assignments WHERE run_id='${run.id}' AND (ground_floor <> (candidate_id::integer % 20=0) OR scribe <> (candidate_id::integer % 50=0))`),'0');
if(count===900000)assert.equal(state.digest,'d24cfe2e305b3222d10d1d6c01f1198960892ac73afc552a9fbd276f62881198');
const active=await api('/allocation/active/'+examId);assert.equal(active.id,run.id);assert.equal(active.result.candidates,count);
const evidence={status:'PASS',count,uploadMs:Math.round(uploaded-start),totalMs:Math.round(performance.now()-start),runId:run.id,digest:state.digest,checks:['resumable chunks','conflict rejection','seal completeness','kill after uncommitted writes','no partial visibility','restart recovery','capacity','unique assignments','one activation event']};
await mkdir('tmp',{recursive:true});await writeFile(`tmp/full-allocation-${seed}.json`,JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));
