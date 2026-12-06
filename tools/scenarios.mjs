import {spawn,execFileSync} from 'node:child_process';
import {endpoints} from './runtime.mjs';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
const args=process.argv.slice(2),pick=name=>{const i=args.indexOf(name);return i<0?undefined:args[i+1];};
const seed=pick('--seed') ?? String(Date.now());if(!/^[a-zA-Z0-9-]{1,64}$/.test(seed))throw Error('Seed must have 1-64 letters, digits or hyphens');
const fullScale=args.includes('--full-scale');
const scenarios=args.includes('--minimum')?['1','2','4','7','10']:[pick('--scenario')];
if(scenarios.some(id=>!['1','2','4','7','10'].includes(id))){console.log('Usage: --minimum OR --scenario 1|2|4|7|10 [--seed value] [--full-scale]');process.exitCode=1;}else{
 if(process.env.DOCKER_RUNNER==='1'){
  const project=process.env.COMPOSE_PROJECT_NAME;if(!project)throw Error('COMPOSE_PROJECT_NAME required');
  let build=process.env.FORCE_WORKER_BUILD==='1';for(const service of ['card-worker','card-urgent-worker'])try{execFileSync('docker',['image','inspect',project+'-'+service],{stdio:'pipe'});}catch{build=true;}
  if(build)execFileSync('docker',['compose','build','card-worker','card-urgent-worker'],{stdio:'inherit'});
 }
 for(const base of [endpoints.applications,endpoints.exams,endpoints.scoring,endpoints.publication,endpoints.gateway]){let ready=false;for(let i=0;i<100;i++){try{ready=(await fetch(base+'/health/ready')).ok;}catch{}if(ready)break;await new Promise(r=>setTimeout(r,200));}if(!ready)throw Error('Service not ready: '+base);}
 await mkdir(`tmp/scenarios/${seed}`,{recursive:true});const results=[];
 const tasks=scenarios.flatMap(id=>id==='1'?[{id:'1',file:'scenario-1.mjs'},{id:'1-property',file:'property-payments.mjs'}]:[{id,file:'scenario-'+id+(fullScale&&['2','4'].includes(id)?'-full':'')+'.mjs'}]);
 for(const {id,file} of tasks){if(fullScale&&id==='4'&&scenarios.includes('2'))process.env.CARD_RUN_ID=JSON.parse(await readFile(`tmp/full-allocation-${seed}-2.json`,'utf8')).runId;const started=Date.now();let output='';const code=await new Promise((resolve,reject)=>{const child=spawn(process.execPath,['tools/'+file,seed+'-'+id],{env:process.env,stdio:['ignore','pipe','pipe']});for(const stream of [child.stdout,child.stderr])stream.on('data',chunk=>{output+=chunk;process.stdout.write(chunk);});child.on('error',reject);child.on('close',resolve);});await writeFile(`tmp/scenarios/${seed}/${id}.log`,output);results.push({scenario:id,passed:code===0,elapsedMs:Date.now()-started});await writeFile(`tmp/scenarios/${seed}/summary.json`,JSON.stringify({seed,scale:fullScale?'Required-scale 900000 allocation/cards, with scoped fault injection':'small failure fixtures; not full-volume qualification',results},null,2));if(code){process.exitCode=1;break;}}
 console.log(JSON.stringify({seed,results,allPassed:results.length===tasks.length&&results.every(r=>r.passed)}));
}

