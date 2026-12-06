import {endpoints} from './runtime.mjs';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {execFileSync,spawn} from 'node:child_process';
async function api(path,body){const r=await fetch(endpoints.publication+'/api'+path,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer local-demo-token','content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});assert.equal(r.status,200,await r.clone().text());return r.json();}
const fixturePath=process.env.SWEEP_FIXTURE ?? 'tmp/publication-fixture.json';const fixture=JSON.parse(await readFile(fixturePath,'utf8'));const pub=await api('/publications/'+fixture.publicationId);fixture.token=(await api('/result-access',{examId:fixture.examId,candidateId:fixture.candidateId})).token;await writeFile(fixturePath,JSON.stringify(fixture));
const concurrency=(process.env.SWEEP_CONCURRENCY ?? '10,25,50,100').split(',').map(Number);const results=[];let stopped=false;
try{await api('/publication-clock',{now:pub.release_at});execFileSync('docker',['compose','stop','scoring','scoring-worker','scoring-outbox'],{stdio:'pipe'});stopped=true;
 for(const value of concurrency){const result=await new Promise((resolve,reject)=>{const child=spawn(process.execPath,['tools/result-load.mjs',fixturePath],{env:{...process.env,CONCURRENCY:String(value),DURATION_SECONDS:process.env.SWEEP_SECONDS ?? '30'},stdio:['ignore','pipe','pipe']});let output='',error='';child.stdout.on('data',chunk=>output+=chunk);child.stderr.on('data',chunk=>error+=chunk);child.on('error',reject);child.on('close',code=>{try{resolve(JSON.parse(output.trim()));}catch{reject(Error(error||output||('Load process exit '+code)));}});});results.push(result);console.log(JSON.stringify(result));await mkdir('tmp',{recursive:true});await writeFile(`tmp/result-sweep-${process.argv[2] ?? 'latest'}.json`,JSON.stringify({fixture:{examId:fixture.examId,publicationId:fixture.publicationId},results},null,2));if(result.status!=='PASS'){process.exitCode=1;break;}}
 await mkdir('tmp',{recursive:true});await writeFile(`tmp/result-sweep-${process.argv[2] ?? 'latest'}.json`,JSON.stringify({fixture:{examId:fixture.examId,publicationId:fixture.publicationId},results},null,2));
}finally{if(stopped)execFileSync('docker',['compose','start','scoring','scoring-worker','scoring-outbox'],{stdio:'pipe'});await api('/publication-clock',{now:null});}


