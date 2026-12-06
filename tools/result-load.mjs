import {endpoints} from './runtime.mjs';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {readFile} from 'node:fs/promises';
const fixture=JSON.parse(await readFile(process.argv[2] ?? 'tmp/publication-fixture.json','utf8'));
const requests=Number(process.env.REQUESTS ?? 1000),concurrency=Number(process.env.CONCURRENCY ?? 25),durationSeconds=Number(process.env.DURATION_SECONDS ?? 0);
assert.ok(Number.isInteger(requests)&&requests>0&&Number.isInteger(concurrency)&&concurrency>0&&Number.isFinite(durationSeconds)&&durationSeconds>=0);
const url=`${process.env.RESULT_BASE_URL ?? endpoints.publication}/api/results/${fixture.examId}/${fixture.candidateId}`;
const warm=await fetch(url,{headers:{authorization:`Bearer ${fixture.token}`}});assert.equal(warm.status,200);assert.equal((await warm.json()).id,fixture.publicationId);
let next=0,failures=0,randomState=8128;const times=[];const cpuStart=process.cpuUsage();const started=performance.now();
await Promise.all(Array.from({length:concurrency},async()=>{for(;;){if(durationSeconds?performance.now()-started>=durationSeconds*1000:next>=requests)return;next++;let requestUrl=url,requestToken=fixture.token,candidateId=fixture.candidateId;if(fixture.dynamicTokens){randomState=(Math.imul(randomState,1664525)+1013904223)>>>0;candidateId='load-'+String(1+randomState%fixture.candidateCount).padStart(7,'0');const body=Buffer.from(JSON.stringify({examId:fixture.examId,candidateId,expires:Date.now()+3600000})).toString('base64url');requestToken=body+'.'+createHmac('sha256',process.env.LOAD_SIGNING_SECRET ?? 'local-result-access-secret').update(body).digest('base64url');requestUrl=`${process.env.RESULT_BASE_URL ?? endpoints.publication}/api/results/${fixture.examId}/${candidateId}`;}const start=performance.now();try{const response=await fetch(requestUrl,{headers:{authorization:`Bearer ${requestToken}`},signal:AbortSignal.timeout(10000)});assert.equal(response.status,200);const body=await response.json();assert.equal(body.id,fixture.publicationId);assert.equal(body.body.candidateId,candidateId);}catch{failures++;}times.push(performance.now()-start);}}));
const elapsedMs=performance.now()-started,cpu=process.cpuUsage(cpuStart);times.sort((a,b)=>a-b);
console.log(JSON.stringify({status:failures?'FAIL':'PASS',population:fixture.candidateCount ?? 1,timingAnomaly:durationSeconds>0&&elapsedMs>durationSeconds*1000+15000,requests:times.length,failures,concurrency,durationSeconds,elapsedMs:Math.round(elapsedMs),requestsPerSecond:Math.round(times.length/(elapsedMs/1000)),p95Ms:Math.round(times[Math.min(times.length-1,Math.floor(times.length*.95))]),p99Ms:Math.round(times[Math.min(times.length-1,Math.floor(times.length*.99))]),clientCpuPercent:Math.round((cpu.user+cpu.system)/(elapsedMs*1000)*100)}));
if(failures)process.exitCode=1;


