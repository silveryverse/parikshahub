import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import QRCode from 'qrcode';
import {endpoints} from './runtime.mjs';
const docker=args=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const sql=q=>docker(['compose','exec','-T','postgres','psql','-U','pariksha','-d','exams','-tAc',q]);
async function api(path,body,status=200,method=body===undefined?'GET':'POST'){const r=await fetch(endpoints.exams+'/api'+path,{method,headers:{authorization:'Bearer local-demo-token','content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});assert.equal(r.status,status,await r.clone().text());return r.headers.get('content-type')?.includes('application/json')?r.json():r.text();}
async function eventually(check){for(let i=0;i<300;i++){if(await check())return;await new Promise(r=>setTimeout(r,200));}throw Error('Timed out');}
const seed=process.argv[2] ?? Date.now().toString();assert.match(seed,/^[a-zA-Z0-9-]+$/);const examId='cards-'+seed;
const people=Array.from({length:20},(_,i)=>({id:`${seed}-${i}`,appliedAt:i,preferences:['a','b','c'],groundFloor:false,scribe:false}));
const snapshot=await api('/allocation/snapshots',{examId,applicants:people,capacities:[{id:'c1',district:'a',centre:'Demo Centre 1',sitting:'Day 1 Morning',seats:20,groundFloor:0,scribes:0}]},201);
const run=await api('/allocation/runs',{snapshotId:snapshot.id},202);await eventually(async()=> (await api('/allocation/runs/'+run.id)).status==='complete');
const fault='card-fault-'+seed,bulk='card-test-'+seed,urgent='card-urgent-test-'+seed;
try{
 const photoBase64=(await QRCode.toBuffer('SYNTHETIC DEMO PHOTO')).toString('base64');
 for(const p of people)await api('/cards/profiles/'+p.id,{name:'Demo Candidate '+p.id,photoBase64},200,'PUT');
 await api('/cards/runs/'+run.id,{},202);assert.equal(sql(`SELECT count(*) FROM admit_cards WHERE run_id='${run.id}'`),'20');
 docker(['compose','run','-d','--no-deps','--name',fault,'-e','CARD_RUN_ID='+run.id,'-e','CARD_TEST_PAUSE_MS=60000','card-worker']);
 await eventually(()=>docker(['logs',fault]).includes('card-test-paused-after-upload'));
 assert.equal(sql(`SELECT count(*) FROM admit_cards WHERE run_id='${run.id}' AND status='ready'`),'0');docker(['kill',fault]);docker(['rm','-f',fault]);
 docker(['compose','run','-d','--no-deps','--name',bulk,'-e','CARD_RUN_ID='+run.id,'card-worker']);
 docker(['compose','run','-d','--no-deps','--name',urgent,'-e','CARD_RUN_ID='+run.id,'card-urgent-worker']);
 await eventually(()=>sql(`SELECT count(*) FROM admit_cards WHERE run_id='${run.id}' AND status='ready'`)==='20');
 assert.equal(sql(`SELECT count(*) FROM outbox WHERE body->>'eventType'='AdmitCardReady' AND body->'payload'->>'runId'='${run.id}'`),'20');
 const cardId=sql(`SELECT id FROM admit_cards WHERE run_id='${run.id}' AND candidate_id='${people[0].id}'`);
 assert.equal((await api('/cards/verify/'+cardId)).valid,true);
 const pdf=await fetch(`${endpoints.exams}/api/cards/${cardId}/download`,{headers:{authorization:'Bearer local-demo-token'}});assert.equal(pdf.status,200);const bytes=Buffer.from(await pdf.arrayBuffer());assert.equal(bytes.subarray(0,5).toString(),'%PDF-');await mkdir('tmp/cards',{recursive:true});await writeFile('tmp/cards/sample.pdf',bytes);
 await api('/cards/profiles/'+people[0].id,{name:'Updated Demo Candidate',photoBase64:(await QRCode.toBuffer('UPDATED DEMO PHOTO')).toString('base64')},200,'PUT');assert.equal((await api('/cards/verify/'+cardId)).valid,false);
 const old=await fetch(`${endpoints.exams}/api/cards/${cardId}/download`,{headers:{authorization:'Bearer local-demo-token'}});assert.equal(old.status,409);
 await eventually(()=>sql(`SELECT count(*) FROM admit_cards WHERE run_id='${run.id}' AND status='ready'`)==='20');assert.equal(sql(`SELECT count(*) FROM admit_cards WHERE run_id='${run.id}' AND candidate_id<>'${people[0].id}' AND profile_version<>1`),'0');
 console.log('PASS 20-card scoped crash recovery, completeness/uniqueness, sampled PDF/QR validity and photo regeneration',run.id);
}finally{for(const name of [fault,bulk,urgent])try{docker(['rm','-f',name]);}catch{}}
