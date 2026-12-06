import assert from 'node:assert/strict';
import {PNG} from 'pngjs';
const base=process.env.PORTAL_URL??'http://localhost:8080',suffix=Date.now().toString(36),examId='application-'+suffix;
async function call(service,path,token='',body){const r=await fetch(`${base}/${service}/api${path}`,{method:body===undefined?'GET':'POST',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});let data;try{data=await r.json();}catch{data={};}return {status:r.status,data};}
async function account(label){const r=await call('applications','/auth/candidates/register','',{username:`app-${label}-${suffix}`,name:'Synthetic applicant',password:'Synthetic-app-pass-2026!'});assert.equal(r.status,201);return r.data;}
async function poll(work,predicate){for(let i=0;i<60;i++){const r=await work();if(predicate(r))return r;await new Promise(resolve=>setTimeout(resolve,300));}throw Error('Projection/job did not become ready within 18 seconds');}
const staff=await call('applications','/auth/login','',{username:'board',password:'Local-demo-2026!'});assert.equal(staff.status,200);const board=staff.data.token;
const catalog={id:examId,title:'Synthetic application exam',opensAt:new Date(Date.now()-60000).toISOString(),closesAt:new Date(Date.now()+3600000).toISOString(),districts:['North','South','Central']};
assert.equal((await call('applications','/examinations',board,catalog)).status,201);
const a=await account('a'),b=await account('b');
assert.equal((await call('applications','/examinations',a.token,{...catalog,id:'forbidden-'+suffix})).status,403);
assert.ok((await call('applications','/examinations')).data.examinations.some(x=>x.id===examId&&x.open));
const draft={examId,preferences:['North','South','Central'],groundFloor:true,scribe:true};
assert.equal((await call('applications','/candidate/applications',a.token,{...draft,preferences:['North','North','South']})).status,400);
assert.equal((await call('applications','/candidate/applications',a.token,{...draft,preferences:['North','South','Unknown']})).status,400);
const saved=await call('applications','/candidate/applications',a.token,draft);assert.equal(saved.status,200);const id=saved.data.id;
assert.equal((await call('applications',`/candidate/applications/${id}/submit`,a.token,{})).status,409);
assert.equal((await call('applications',`/candidate/applications/${id}/submit`,b.token,{})).status,404);
const photo=PNG.sync.write(new PNG({width:10,height:10})).toString('base64');const profile={name:'Synthetic applicant',dateOfBirth:'2000-01-01',photoBase64:photo};
assert.equal((await call('applications','/candidate/profile',a.token,{...profile,photoBase64:'aGVsbG8='})).status,400);
assert.equal((await call('applications','/candidate/profile',a.token,profile)).status,200);
assert.equal((await call('applications','/candidate/profile',b.token)).data.profile,null);
assert.equal((await call('applications','/candidate/profile',a.token,{...profile,candidateId:b.candidateId})).status,400);
const submits=await Promise.all(Array.from({length:5},()=>call('applications',`/candidate/applications/${id}/submit`,a.token,{})));submits.forEach(r=>assert.equal(r.status,200));
assert.equal((await call('applications','/candidate/applications',a.token,draft)).status,409);
assert.equal((await call('applications','/candidate/profile',a.token,{name:'Changed name',dateOfBirth:'2000-01-01'})).status,409);
assert.equal((await call('applications','/candidate/applications',b.token)).data.applications.length,0);
let eligible=await call('exams',`/allocation/eligible/${examId}`,board);assert.equal(eligible.data.applicants.length,0);
const fees=(await call('applications','/candidate/fees',a.token)).data.fees;assert.equal(fees.length,1);
assert.equal((await call('applications',`/candidate/fees/${fees[0].id}/pay`,a.token,{})).status,200);
assert.equal((await call('applications',`/candidate/fees/${fees[0].id}/reconcile`,a.token,{})).status,200);
eligible=await poll(()=>call('exams',`/allocation/eligible/${examId}`,board),r=>r.status===200&&r.data.applicants.length===1);assert.equal(eligible.data.applicants[0].candidate_id,a.candidateId);
const snapshot=await call('exams','/allocation/eligible-snapshots',board,{examId,capacities:[{id:'centre-1',district:'North',centre:'Test centre',sitting:'1',seats:1,groundFloor:1,scribes:1}]});assert.equal(snapshot.status,201);
const run=await call('exams','/allocation/runs',board,{snapshotId:snapshot.data.id});assert.equal(run.status,202);await poll(()=>call('exams',`/allocation/runs/${run.data.id}`,board),r=>r.data.status==='complete');
const assignments=await call('exams',`/allocation/runs/${run.data.id}/assignments`,board);assert.equal(assignments.data.assignments[0].candidate_id,a.candidateId);
// Settlement may arrive before submission; joining both events must still be correct.
assert.equal((await call('applications','/candidate/profile',b.token,profile)).status,200);
const earlyFee=await call('applications','/candidate/fees',b.token,{examId});assert.equal(earlyFee.status,201);
assert.equal((await call('applications',`/candidate/fees/${earlyFee.data.id}/pay`,b.token,{})).status,200);
assert.equal((await call('applications',`/candidate/fees/${earlyFee.data.id}/reconcile`,b.token,{})).status,200);
const laterDraft=await call('applications','/candidate/applications',b.token,{...draft,groundFloor:false,scribe:false});assert.equal(laterDraft.status,200);
assert.equal((await call('applications',`/candidate/applications/${laterDraft.data.id}/submit`,b.token,{})).status,200);
await poll(()=>call('exams',`/allocation/eligible/${examId}`,board),r=>r.data.applicants.length===2);
const closed={...catalog,id:examId+'-closed',opensAt:'2020-01-01T00:00:00Z',closesAt:'2020-01-02T00:00:00Z'};assert.equal((await call('applications','/examinations',board,closed)).status,201);assert.equal((await call('applications','/candidate/applications',b.token,{...draft,examId:closed.id})).status,409);
console.log('Application smoke passed: profiles/photos, ownership, distinct/listed preferences, closed window, concurrent idempotent submission, frozen data, fee settlement, event projection and actual allocation. Card workers were not started.');
