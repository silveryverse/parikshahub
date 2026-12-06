import {endpoints} from './runtime.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import QRCode from 'qrcode';
import {S3Client,GetObjectCommand} from '@aws-sdk/client-s3';
const digest=b=>createHash('sha256').update(b).digest('hex');
const docker=args=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const sql=q=>docker(['compose','exec','-T','postgres','psql','-U','pariksha','-d','scoring','-tAc',q]);
async function api(path,body,status=200,method=body===undefined?'GET':'POST'){const r=await fetch(endpoints.scoring+'/api'+path,{method,headers:{authorization:'Bearer local-demo-token','content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});assert.equal(r.status,status,await r.clone().text());return r.json();}
async function ready(){for(let i=0;i<100;i++){try{if((await fetch(endpoints.scoring+'/health/ready')).ok)return;}catch{}await new Promise(r=>setTimeout(r,200));}throw Error('Scoring API not ready');}
const seed=process.argv[2] ?? Date.now().toString();assert.match(seed,/^[a-zA-Z0-9-]+$/);
const image=await QRCode.toBuffer('synthetic scanned sheet '+seed,{width:600});const split=Math.floor(image.length/2);const parts=[image.subarray(0,split),image.subarray(split)];
const desc={examId:'scan-'+seed,sitting:'1',candidateId:'candidate-1',checksum:digest(image),bytes:image.length,chunks:2};
const batch=await api('/scans/batches',{batchId:'batch-'+seed,hubId:'hub-a',sheets:[desc]},201);const sheet=batch.sheets[0];
const chunk=(index,bytes)=>api(`/scans/sheets/${sheet.id}/chunks/${index}`,{dataBase64:bytes.toString('base64'),checksum:digest(bytes)},200,'PUT');
await chunk(0,parts[0]);await api(`/scans/sheets/${sheet.id}/complete`,{},409);
docker(['compose','restart','scoring']);await ready();
assert.equal((await api('/scans/sheets/'+sheet.id)).chunks.length,1);
const duplicates=await Promise.all(Array.from({length:5},()=>api('/scans/batches',{batchId:'batch-'+seed,hubId:'hub-b',sheets:[desc]},201)));assert.ok(duplicates.every(x=>x.id===batch.id&&x.sheets[0].id===sheet.id));
await Promise.all([chunk(0,parts[0]),chunk(1,parts[1]),chunk(1,parts[1])]);
await api(`/scans/sheets/${sheet.id}/chunks/1`,{dataBase64:'YmFk',checksum:digest(Buffer.from('bad'))},409,'PUT');
const completed=await Promise.all(Array.from({length:5},()=>api(`/scans/sheets/${sheet.id}/complete`,{})));assert.ok(completed.every(x=>x.status==='ingested'));
const otherBatch=await api('/scans/batches',{batchId:'alternate-'+seed,hubId:'hub-c',sheets:[desc]},201);assert.equal(otherBatch.sheets[0].id,sheet.id);
const stored=await api('/scans/sheets/'+sheet.id);
const storage=new S3Client({region:'us-east-1',endpoint:endpoints.s3,forcePathStyle:true,credentials:{accessKeyId:'pariksha',secretAccessKey:'local-development-only'}});
try{const object=await storage.send(new GetObjectCommand({Bucket:'answer-sheets',Key:stored.object_key}));assert.deepEqual(Buffer.from(await object.Body.transformToByteArray()),image);}finally{storage.destroy();}
await api('/scans/batches',{batchId:'conflict-'+seed,hubId:'hub-b',sheets:[{...desc,checksum:digest('different')}]},409);
assert.equal(sql(`SELECT count(*) FROM answer_sheets WHERE exam_id='${desc.examId}' AND candidate_id='candidate-1'`),'1');
assert.equal(sql(`SELECT count(*) FROM outbox WHERE body->>'eventType'='SheetIngested' AND body->>'aggregateId'='${sheet.id}'`),'1');
// Corrupt image is durably retained for review and cannot block the next healthy image.
for(const [index,bytes] of [Buffer.from('corrupt-image'),image].entries()){
 const d={...desc,candidateId:'candidate-'+(index+2),checksum:digest(bytes),bytes:bytes.length,chunks:1};const b=await api('/scans/batches',{batchId:`extra-${seed}-${index}`,hubId:'hub-a',sheets:[d]},201);const id=b.sheets[0].id;await api(`/scans/sheets/${id}/chunks/0`,{dataBase64:bytes.toString('base64'),checksum:digest(bytes)},200,'PUT');assert.equal((await api(`/scans/sheets/${id}/complete`,{})).status,index===0?'review_corrupt':'ingested');
}
assert.ok((await api('/scans/review')).sheets.some(s=>s.exam_id===desc.examId&&s.candidate_id==='candidate-2'));
console.log('PASS interrupted/resumed S3 upload, API restart, duplicate hubs/batches/chunks, one ingestion event, conflict rejection, corrupt review isolation',sheet.id);

