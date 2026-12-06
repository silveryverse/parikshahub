import {endpoints} from './runtime.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {generateSheet} from '../dist/scoring-engine.js';
const seed=process.argv[2] ?? Date.now().toString();const examId='score-'+seed;
async function api(path,body,status=200,method=body===undefined?'GET':'POST'){const r=await fetch(endpoints.scoring+'/api'+path,{method,headers:{authorization:'Bearer local-demo-token','content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});assert.equal(r.status,status,await r.clone().text());return r.json();}
async function eventually(check){for(let i=0;i<300;i++){if(await check())return;await new Promise(r=>setTimeout(r,200));}throw Error('Timed out');}
const sheets=[];const initialKeys=[],finalKeys=[];
const base=Array.from({length:150},()=>({accepted:['A'],dropped:false}));
const revised=structuredClone(base);revised[0].accepted=['B'];revised[1].accepted=['C'];revised[2].accepted=['D'];revised[3]={accepted:[],dropped:true};
for(let sitting=1;sitting<=3;sitting++){
 initialKeys.push((await api('/keys',{examId,sitting:String(sitting),questions:base,final:false,reason:'Provisional key'},201)).id);
 finalKeys.push((await api('/keys',{examId,sitting:String(sitting),questions:revised,final:true,reason:'Three changed answers and one dropped question'},201)).id);
 for(let candidate=0;candidate<3;candidate++){
  const responses=Array.from({length:150},(_,q)=>candidate===0?(q<150/sitting?'A':null):candidate===1?'B':null);const image=generateSheet(responses);const checksum=createHash('sha256').update(image).digest('hex');const descriptor={examId,sitting:String(sitting),candidateId:`s${sitting}-c${candidate}`,checksum,bytes:image.length,chunks:1};
  const batch=await api('/scans/batches',{batchId:`${examId}-${sitting}-${candidate}`,hubId:'generated-hub',sheets:[descriptor]},201);const id=batch.sheets[0].id;
  await api(`/scans/sheets/${id}/chunks/0`,{dataBase64:image.toString('base64'),checksum},200,'PUT');await api(`/scans/sheets/${id}/complete`,{});sheets.push(id);
 }
}
for(const id of sheets)await eventually(async()=>{try{return (await api('/answers/'+id)).responses.length===150;}catch{return false;}});
const first=await api('/scoring/runs',{examId,keyIds:initialKeys,expectedSheets:9},202);await eventually(async()=> (await api('/scoring/runs/'+first.id)).status==='complete');
const second=await api('/scoring/runs',{examId,keyIds:finalKeys,expectedSheets:9},202);await eventually(async()=> (await api('/scoring/runs/'+second.id)).status==='complete');
const before=(await api(`/scoring/runs/${first.id}/marks`)).marks;const after=(await api(`/scoring/runs/${second.id}/marks`)).marks;
assert.equal(after.length,9);for(let i=0;i<9;i++){const category=Number(after[i].candidate_id.at(-1));const sitting=Number(after[i].sitting);assert.equal(before[i].raw_quarters,[600/sitting,-150,0][category]);assert.equal(after[i].raw_quarters,[600/sitting-15,-140,4][category]);
const shiftRaw=[(600/sitting-15)/4,-35,1];const overallRaw=[1,2,3].flatMap(s=>[(600/s-15)/4,-35,1]);const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;const sd=a=>Math.sqrt(mean(a.map(v=>(v-mean(a))**2)));const expected=((after[i].raw_quarters/4-mean(shiftRaw))/sd(shiftRaw))*sd(overallRaw)+mean(overallRaw);assert.equal(Number(after[i].normalised),Number(expected.toFixed(2)));assert.ok(finalKeys.includes(after[i].key_id));assert.equal(after[i].details[3].dropped,true);assert.equal(after[i].details[3].quarters,4);assert.equal(after[i].checksum.length,64);assert.equal(after[i].normalisation_version,'population-numeric-v1');}
assert.deepEqual((await api(`/scoring/runs/${first.id}/marks`)).marks,before);
await api('/scoring/runs',{examId,keyIds:finalKeys.slice(0,2),expectedSheets:9},409);
console.log('PASS 9 sheets / 3 sittings: image extraction, immutable keys, revised answers/drop, complete rescoring, recomputed normalisation, provenance and unchanged old marks',first.id,second.id);

