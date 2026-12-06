import {endpoints} from './runtime.mjs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
async function api(path,body,status=200){const r=await fetch(endpoints.exams+'/api'+path,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer local-demo-token','content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});assert.equal(r.status,status,await r.clone().text());return r.json();}
async function wait(id){for(let i=0;i<100;i++){const r=await api('/allocation/runs/'+id);if(r.status!=='queued')return r;await new Promise(r=>setTimeout(r,200));}throw Error('Allocation timed out');}
const seed=process.argv[2] ?? Date.now().toString();
const examId='scenario2-'+seed;
const input={examId,applicants:Array.from({length:100},(_,i)=>({id:String(i),appliedAt:i,preferences:['a','b','c'],groundFloor:i%10===0,scribe:i%20===0})),capacities:[{id:'a1',district:'a',centre:'1',sitting:'1',seats:100,groundFloor:20,scribes:10}]};
execFileSync('docker',['compose','stop','exams-worker'],{stdio:'pipe'});
let run;
try{const snapshot=await api('/allocation/snapshots',input,201);run=await api('/allocation/runs',{snapshotId:snapshot.id},202);const repeated=await Promise.all(Array.from({length:5},()=>api('/allocation/runs',{snapshotId:snapshot.id},202)));assert.ok(repeated.every(x=>x.id===run.id));assert.equal((await api('/allocation/runs/'+run.id)).status,'queued');}finally{execFileSync('docker',['compose','start','exams-worker'],{stdio:'pipe'});}
assert.equal((await wait(run.id)).status,'complete');
const active=await api('/allocation/active/'+examId);assert.equal(active.result.assignments.length,100);assert.equal(new Set(active.result.assignments.map(x=>x.candidateId)).size,100);assert.ok(active.result.usage.every(x=>x.seats<=100&&x.groundFloor<=20&&x.scribes<=10));
const snapshot2=await api('/allocation/snapshots',{...input,examId:examId+'-rerun',applicants:[...input.applicants].reverse()},201);const run2=await api('/allocation/runs',{snapshotId:snapshot2.id},202);assert.equal((await wait(run2.id)).digest,active.digest);
const bad=await api('/allocation/snapshots',{...input,examId:examId+'-bad',capacities:[]},201);const badRun=await api('/allocation/runs',{snapshotId:bad.id},202);assert.equal((await wait(badRun.id)).status,'failed');await api('/allocation/active/'+examId+'-bad',undefined,404);
console.log('PASS queued restart recovery, duplicate requests, deterministic activation, infeasible plan isolation',examId);
