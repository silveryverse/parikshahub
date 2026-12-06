import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import QRCode from 'qrcode';
const docker=args=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const sql=q=>docker(['compose','exec','-T','postgres','psql','-U','pariksha','-d','exams','-tAc',q]);
async function api(path,body,status=200,method=body===undefined?'GET':'POST'){const r=await fetch('http://localhost:3002/api'+path,{method,headers:{authorization:'Bearer local-demo-token','content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});assert.equal(r.status,status,await r.clone().text());return r.json();}
async function eventually(check){for(let i=0;i<300;i++){if(await check())return;await new Promise(r=>setTimeout(r,100));}throw Error('Timed out');}
const seed=process.argv[2] ?? Date.now().toString();assert.match(seed,/^[a-zA-Z0-9-]+$/);
const people=Array.from({length:4},(_,i)=>({id:`hard-${seed}-${i}`,appliedAt:i,preferences:['a','b','c'],groundFloor:false,scribe:false}));
const snapshot=await api('/allocation/snapshots',{examId:'hard-'+seed,applicants:people,capacities:[{id:'a',district:'a',centre:'Demo',sitting:'Morning',seats:4,groundFloor:0,scribes:0}]},201);
const run=await api('/allocation/runs',{snapshotId:snapshot.id},202);await eventually(async()=> (await api('/allocation/runs/'+run.id)).status==='complete');
const photoBase64=(await QRCode.toBuffer('synthetic-photo')).toString('base64');
docker(['compose','stop','card-worker']);
try{
 for(const person of people)await api('/cards/profiles/'+person.id,{name:'Demo Candidate',photoBase64},200,'PUT');
 assert.equal(sql(`SELECT count(*) FROM card_profiles WHERE photo IS NOT NULL`),'0');
 assert.equal(sql(`SELECT count(*) FROM admit_cards WHERE run_id='${run.id}' AND status='queued' AND priority=0`),'4');
 await api('/cards/profiles/'+people[0].id,{name:'Updated Candidate',photoBase64},200,'PUT');
 await eventually(()=>sql(`SELECT count(*) FROM admit_cards WHERE run_id='${run.id}' AND candidate_id='${people[0].id}' AND profile_version=2 AND status='ready'`)==='1');
 assert.equal(sql(`SELECT count(*) FROM admit_cards WHERE run_id='${run.id}' AND status='queued' AND priority=0`),'3');
 // Valid PNG signature with corrupt body passes ingress signature check but must not poison the queue.
 await api('/cards/profiles/'+people[3].id,{name:'Corrupt Photo',photoBase64:Buffer.from([137,80,78,71,13,10,26,10]).toString('base64')},200,'PUT');
 await eventually(()=>sql(`SELECT count(*) FROM admit_cards WHERE run_id='${run.id}' AND status='failed'`)==='1');
 const failures=await api('/cards/failures/'+run.id);assert.equal(failures.failures.length,1);assert.equal(failures.failures[0].attempts,3);
 const retryId=failures.failures[0].id;
 assert.equal(sql(`SELECT string_agg(round(extract(epoch FROM(next_attempt_at-failed_at))*1000)::text,',' ORDER BY attempt) FROM card_retry_history WHERE card_id='${retryId}' AND NOT terminal`),'1000,2000');
 assert.equal(sql(`SELECT count(*) FROM (SELECT failed_at,lag(next_attempt_at) OVER(ORDER BY attempt) AS previous_due FROM card_retry_history WHERE card_id='${retryId}') t WHERE failed_at<previous_due`),'0');
 assert.equal(sql(`SELECT count(*) FROM outbox WHERE body->>'eventType'='AdmitCardFailed' AND body->'payload'->>'runId'='${run.id}'`),'1');
}finally{docker(['compose','start','card-worker']);}
await eventually(()=>sql(`SELECT count(*) FROM admit_cards WHERE run_id='${run.id}' AND status='ready'`)==='3');
console.log('PASS S3-only profiles, reserved urgent worker while bulk stopped, delayed retry, terminal failure event, healthy jobs continue',run.id);

