import {allocate} from '../dist/allocation.js';
import assert from 'node:assert/strict';
const capacities=Array.from({length:450*6},(_,i)=>({id:String(i).padStart(5,'0'),district:String(Math.floor(i/6)%30),centre:String(Math.floor(i/6)),sitting:String(i%6),seats:400,groundFloor:80,scribes:40}));
const applicants=Array.from({length:900000},(_,i)=>({id:String(i).padStart(7,'0'),appliedAt:i,preferences:[String(i%30),String((i+1)%30),String((i+2)%30)],groundFloor:i%20===0,scribe:i%50===0}));
const start=performance.now();const plan=allocate(applicants,capacities);const first=performance.now();const repeated=allocate(applicants.reverse(),capacities.reverse());
assert.equal(plan.digest,repeated.digest);assert.equal(plan.assignments.length,900000);assert.equal(new Set(plan.assignments.map(x=>x.candidateId)).size,900000);
for(const c of plan.usage){assert.ok(c.seats<=400);assert.ok(c.groundFloor<=80);assert.ok(c.scribes<=40);}
console.log(JSON.stringify({applicants:900000,firstRunMs:Math.round(first-start),secondRunMs:Math.round(performance.now()-first),digest:plan.digest,status:'PASS'}));
