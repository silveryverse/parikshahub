import {endpoints} from './runtime.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {PNG} from 'pngjs';
import {S3Client,PutObjectCommand} from '@aws-sdk/client-s3';
const sql=q=>execFileSync('docker',['compose','exec','-T','postgres','psql','-U','pariksha','-d','exams','-tAc',q],{encoding:'utf8'}).trim();
const expected=Number(process.env.CARD_EXPECTED ?? 900000),limit=Number(process.env.CARD_LIMIT ?? expected);assert.ok(Number.isInteger(expected)&&expected>0&&expected<=900000&&Number.isInteger(limit)&&limit>0&&limit<=expected);
function findRun(){return sql(`SELECT a.run_id FROM active_allocations a JOIN allocation_assignments x ON x.run_id=a.run_id GROUP BY a.run_id HAVING count(*)=${expected} ORDER BY a.run_id LIMIT 1`);}
let runId=process.env.CARD_RUN_ID;
if(!runId&&expected===900000){const seed='cards-'+(process.argv[2]??Date.now());execFileSync(process.execPath,['tools/scenario-2-full.mjs',seed],{stdio:'inherit'});runId=JSON.parse(await readFile(`tmp/full-allocation-${seed}.json`,'utf8')).runId;}
if(!runId){assert.equal(expected,900000,'Create a suitable real allocation before using a smaller count');execFileSync(process.execPath,['tools/scenario-2-full.mjs','cards-'+Date.now()],{stdio:'inherit'});runId=findRun();}
assert.match(runId,/^[a-f0-9-]{36}$/);assert.equal(sql(`SELECT count(*) FROM allocation_assignments WHERE run_id='${runId}'`),String(expected));
const portrait=new PNG({width:64,height:80});portrait.data.fill(255);for(let y=0;y<80;y++)for(let x=0;x<64;x++){if((x-32)**2+(y-23)**2<14**2||((x-32)/26)**2+((y-73)/27)**2<1){const i=(y*64+x)*4;portrait.data[i]=45;portrait.data[i+1]=75;portrait.data[i+2]=95;}}
const photo=PNG.sync.write(portrait),photoKey=createHash('sha256').update(photo).digest('hex')+'.png';const s3=new S3Client({region:'us-east-1',endpoint:endpoints.s3,forcePathStyle:true,credentials:{accessKeyId:'pariksha',secretAccessKey:'local-development-only'}});
try{await s3.send(new PutObjectCommand({Bucket:'candidate-photos',Key:photoKey,Body:photo,ContentType:'image/png'}));}finally{s3.destroy();}
console.log('Preparing profiles from real allocation',runId,limit,'of',expected,'(shared synthetic portrait)');
sql(`INSERT INTO card_profiles(candidate_id,name,photo_key) SELECT candidate_id,'Demo Candidate '||candidate_id,'${photoKey}' FROM allocation_assignments WHERE run_id='${runId}' ORDER BY candidate_id LIMIT ${limit} ON CONFLICT(candidate_id) DO NOTHING; ANALYZE card_profiles; ANALYZE allocation_assignments; ANALYZE allocation_capacity_details;`);
const prepared=Number(sql(`SELECT count(*) FROM card_profiles p JOIN allocation_assignments x ON x.candidate_id=p.candidate_id WHERE x.run_id='${runId}'`));
const response=await fetch(`${endpoints.exams}/api/cards/runs/${runId}`,{method:'POST',headers:{authorization:'Bearer local-demo-token','content-type':'application/json'},body:'{}'});assert.equal(response.status,202,await response.clone().text());const queued=await response.json();
await mkdir('tmp',{recursive:true});let old={};try{old=JSON.parse(await readFile('tmp/card-scale-state.json','utf8'));}catch{}
const state={...(old.runId===runId?old:{}),runId,expected,preparedProfiles:prepared,photoKey,fixture:'Real allocation; one synthetic portrait shared by generated candidates',startedAt:old.runId===runId?old.startedAt:new Date().toISOString()};await writeFile('tmp/card-scale-state.json',JSON.stringify(state,null,2));
console.log(JSON.stringify({runId,expected,preparedProfiles:prepared,...queued}));
