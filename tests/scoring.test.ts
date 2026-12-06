import test from 'node:test';
import assert from 'node:assert/strict';
import {generateSheet,extractSheet,score,Response,KeyQuestion} from '../src/scoring-engine.js';
test('synthetic sheet extraction roundtrips 150 marks and blanks',()=>{const responses=Array.from({length:150},(_,i)=>(['A','B','C','D',null] as Response[])[i%5]);assert.deepEqual(extractSheet(generateSheet(responses)),responses);});
test('quarter-point scoring handles blank, multiple accepted answers and dropped questions',()=>{const responses:Response[]=Array(150).fill(null);responses[0]='B';responses[1]='D';responses[2]='A';const key:KeyQuestion[]=Array.from({length:150},()=>({accepted:['A'],dropped:false}));key[0]={accepted:['A','B'],dropped:false};key[2]={accepted:[],dropped:true};const marks=score(responses,key);assert.equal(marks.rawQuarters,7);assert.equal(marks.wrong,1);assert.deepEqual(marks.details.slice(0,4).map(x=>x.quarters),[4,-1,4,0]);});
