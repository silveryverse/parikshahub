import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {endpoints} from './runtime.mjs';
const seed=process.argv[2] ?? String(Date.now());let state=2166136261;for(const c of seed)state=Math.imul(state^c.charCodeAt(0),16777619)>>>0;const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/2**32;};
async function request(base,path,body,token='local-demo-token',status=200){const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});assert.equal(r.status,status,await r.clone().text());return r.json();}
const app=(path,body,status)=>request(endpoints.applications+'/api',path,body,'local-demo-token',status);
const gateway=(path,body)=>request(endpoints.gateway,path,body,'local-gateway-secret');
const feeIds=[];
for(let sequence=0;sequence<10;sequence++){
 const fee=await app('/fees',{candidateId:`fuzz-${seed}-${sequence}`,examId:'property-exam'},201);feeIds.push(fee.id);await app(`/fees/${fee.id}/pay`,{timeout:true},504);
 const actions=Array.from({length:32},()=>({kind:Math.floor(random()*5),timeout:random()<.5,delay:random()<.5?0:3600,advance:Math.floor(random()*3601)}));
 for(let i=0;i<actions.length;i+=4){await Promise.all(actions.slice(i,i+4).map(a=>{switch(a.kind){case 0:return app(`/fees/${fee.id}/pay`,{timeout:a.timeout},a.timeout?504:200);case 1:return gateway('/callbacks',{id:fee.id,delaySeconds:a.delay});case 2:return gateway('/clock/advance',{seconds:a.advance});case 3:return gateway('/callbacks/flush',{});default:return app(`/fees/${fee.id}/reconcile`,{});}}));assert.equal((await gateway(`/charges/${fee.id}`)).charges.length,1);}
 await app(`/fees/${fee.id}/reconcile`,{});assert.equal((await app(`/fees/${fee.id}`)).status,'paid');
}
const ids=feeIds.map(id=>`'${id}'`).join(',');const output=execFileSync('docker',['compose','exec','-T','postgres','psql','-U','pariksha','-d','applications','-tAc',`SELECT count(*) FROM (SELECT body->>'aggregateId' FROM outbox WHERE body->>'eventType'='FeeSettled' AND body->>'aggregateId' IN (${ids}) GROUP BY body->>'aggregateId' HAVING count(*)=1) t`],{encoding:'utf8'}).trim();assert.equal(output,'10');
console.log('PASS property test: 10 seeded random action sequences, 320 actions with concurrency/reordering; one charge and one settlement event per fee');
