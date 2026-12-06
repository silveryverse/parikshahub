// Isolated first-start check. Never mounts the live card store or uses the live project.
import {execFileSync} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const project='pariksha-clean-'+Date.now(),imagePrefix=process.env.CLEAN_IMAGE_PREFIX??project,dir=resolve('tmp',project),config=resolve(dir,'compose.json');
await mkdir(dir,{recursive:true});
function docker(args){return execFileSync('docker',args,{encoding:'utf8',stdio:['pipe','pipe','pipe'],maxBuffer:10*1024*1024});}
const parsed=JSON.parse(docker(['compose','--profile','cards','--profile','tools','config','--format','json']));
parsed.name=project;
for(const [name,service] of Object.entries(parsed.services)){
 for(const port of service.ports??[])port.published='0';
 if(name==='card-objectstore')service.volumes=[{type:'volume',source:'clean-cards',target:'/data'},...service.volumes.filter(v=>v.target!=='/data')];
 if(service.build&&name!=='portal'&&name!=='scenarios'){delete service.build;service.image=imagePrefix+'-app';}
 if(name==='portal'){delete service.build;service.image=imagePrefix+'-portal';}
 if(name==='scenarios'){delete service.build;service.image=imagePrefix+'-tools';}
}
parsed.volumes['clean-cards']={};
// Resolved Compose configuration records volume names with the live project prefix.
// Remove them so all volumes belong exclusively to this isolated project.
for(const volume of Object.values(parsed.volumes))delete volume.name;
for(const network of Object.values(parsed.networks??{}))delete network.name;
await writeFile(config,JSON.stringify(parsed,null,2));
const compose=(args)=>docker(['compose','-p',project,'-f',config,'--profile','cards',...args]);
try{
 if(!process.env.CLEAN_IMAGE_PREFIX)for(const [file,tag] of [['Dockerfile','app'],['web/Dockerfile','portal'],['Dockerfile.tools','tools']]){console.log('BUILD',tag);execFileSync('docker',['build','-f',file,'-t',project+'-'+tag,'.'],{stdio:'inherit'});}
 console.log('START',project);compose(['up','-d','--wait','--wait-timeout','240']);
 let seed='';for(let attempt=0;attempt<120;attempt++){seed=compose(['logs','--no-log-prefix','seed']);if(seed.includes('"seeded": true'))break;await new Promise(r=>setTimeout(r,500));}if(!seed.includes('"seeded": true'))throw Error('Seed did not finish: '+seed);
 console.log('PASS initial seed');
 for(const service of ['applications','exams','scoring','publication']){const count=compose(['exec','-T','postgres','psql','-U','pariksha','-d',service,'-Atc','SELECT count(*) FROM drizzle.__drizzle_migrations']).trim();if(count!=='2')throw Error(service+' migration count '+count);console.log('PASS '+service+' Drizzle migration records=2');}compose(['run','--rm','--no-deps','seed']);console.log('PASS idempotent seed rerun');
 const portalPort=compose(['port','portal','80']).trim().split(':').at(-1);const response=await fetch(`http://localhost:${portalPort}`);if(!response.ok)throw Error('Portal failed');console.log('PASS portal HTTP');
 for(const worker of ['card-worker','card-urgent-worker']){const state=JSON.parse(compose(['ps','--format','json',worker]));if(state.State!=='running')throw Error(worker+' not running');console.log('PASS '+worker+' running idle');}
 console.log(compose(['ps','--all']));
 await writeFile(resolve(dir,'evidence.txt'),seed+'\n'+compose(['ps','--all']));
 console.log('PASS isolated clean-start; evidence '+dir);
}catch(error){let logs='';try{logs=compose(['logs','--tail','100']);}catch{}await writeFile(resolve(dir,'failure.txt'),String(error.stderr??error.stack)+'\n'+logs);throw error;}finally{try{compose(['down','--remove-orphans']);}catch(error){console.error('Clean project shutdown failed',error.message);}console.log('Isolated volumes retained; check did not intentionally mutate live project resources.');}
