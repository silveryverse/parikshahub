import assert from 'node:assert/strict';
const base=process.env.PORTAL_URL??'http://localhost:8080';
async function call(service,path,token,body){const response=await fetch(`${base}/${service}/api${path}`,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json',authorization:`Bearer ${token??''}`},body:body===undefined?undefined:JSON.stringify(body)});const text=await response.text();let data;try{data=JSON.parse(text);}catch{data={text};}return {status:response.status,data};}
const login=async username=>{const result=await call('applications','/auth/login','',{username,password:'Local-demo-2026!'});assert.equal(result.status,200,JSON.stringify(result));return result.data.token;};
assert.equal((await fetch(base)).status,200);
assert.equal((await call('applications','/auth/login','',{username:'finance',password:'incorrect'})).status,401);
const finance=await login('finance'),scanner=await login('scanner'),expert=await login('expert'),board=await login('board');
assert.equal((await call('exams','/cards/status/00000000-0000-4000-8000-000000000001',finance)).status,403);
assert.equal((await call('scoring','/scans/review',finance)).status,403);
assert.equal((await call('scoring','/scans/review',scanner)).status,200);
assert.equal((await call('scoring','/scoring/runs/00000000-0000-4000-8000-000000000001',scanner)).status,403);
assert.equal((await call('scoring','/scoring/runs/00000000-0000-4000-8000-000000000001',expert)).status,404);
assert.equal((await call('publication','/result-cache/status',expert)).status,403);
assert.equal((await call('publication','/result-cache/status',board)).status,200);
const fee=await call('applications','/fees',finance,{candidateId:'portal-smoke-candidate',examId:'portal-smoke-exam'});assert.equal(fee.status,201);
assert.equal((await call('applications',`/fees/${fee.data.id}`,finance)).status,200);
assert.equal((await call('applications',`/fees/${fee.data.id}`,scanner)).status,403);
assert.equal((await call('applications',`/fees/${fee.data.id}`,finance+'x')).status,401);
console.log('Portal smoke passed: four role logins, wrong password, cross-service role restrictions, tampered session and fee create/read.');
