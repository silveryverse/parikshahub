import {endpoints} from './runtime.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { S3Client, CreateBucketCommand, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, DeleteBucketCommand } from '@aws-sdk/client-s3';
const services=['applications','exams','scoring','publication'];
function compose(args,input){return execFileSync('docker',['compose',...args],{encoding:'utf8',input,stdio:['pipe','pipe','pipe']}).trim();}
function sql(database,statement){return compose(['exec','-T','postgres','psql','-U','pariksha','-d',database,'-At','-v','ON_ERROR_STOP=1'],statement);}
async function eventually(check, label){const end=Date.now()+60000;while(Date.now()<end){try{if(await check()){console.log(`PASS ${label}`);return;}}catch{}await new Promise(r=>setTimeout(r,500));}throw new Error(`Timed out: ${label}`);}
for(const [index,service] of services.entries()) await eventually(async()=>{const response=await fetch(`${endpoints[service]}/health/ready`,{signal:AbortSignal.timeout(2000)});return response.ok&&(await response.json()).service===service;},`${service} ready`);
assert.equal(compose(['exec','-T','redis','redis-cli','ping']),'PONG');console.log('PASS Redis');
const s3=new S3Client({region:'us-east-1',endpoint:endpoints.s3,forcePathStyle:true,credentials:{accessKeyId:'pariksha',secretAccessKey:'local-development-only'}});
const bucket=`smoke-${randomUUID()}`;
await s3.send(new CreateBucketCommand({Bucket:bucket}));
try{await s3.send(new PutObjectCommand({Bucket:bucket,Key:'proof.txt',Body:'durable object proof'}));const result=await s3.send(new GetObjectCommand({Bucket:bucket,Key:'proof.txt'}));assert.equal(await result.Body.transformToString(),'durable object proof');console.log('PASS S3 signed write/read');}finally{await s3.send(new DeleteObjectCommand({Bucket:bucket,Key:'proof.txt'}));await s3.send(new DeleteBucketCommand({Bucket:bucket}));s3.destroy();}
const id=randomUUID();const event={eventId:id,eventType:'InfrastructureProbe',schemaVersion:1,occurredAt:new Date().toISOString(),correlationId:randomUUID(),causationId:null,aggregateId:id,aggregateVersion:1,payload:{probe:true}};
sql('applications',`INSERT INTO outbox(id,body) VALUES('${id}','${JSON.stringify(event)}');`);
for(const service of services)await eventually(()=>sql(service,`SELECT count(*) FROM event_history WHERE event_id='${id}';`)==='1',`${service} receives outbox event`);
// Force duplicate delivery of the same event, then kill/restart one consumer.
sql('applications',`UPDATE outbox SET published_at=NULL WHERE id='${id}';`);
compose(['kill','scoring-worker']);compose(['up','-d','--no-deps','scoring-worker']);
await eventually(()=>sql('applications',`SELECT published_at IS NOT NULL FROM outbox WHERE id='${id}';`)==='t','duplicate event dispatched');
await eventually(()=>{const queues=JSON.parse(compose(['exec','-T','rabbitmq','rabbitmqctl','list_queues','name','messages','--formatter','json']));return queues.filter(q=>q.name.endsWith('.bulk')).every(q=>q.messages===0);},'consumer queues drained');
for(const service of services){assert.equal(sql(service,`SELECT count(*) FROM inbox WHERE event_id='${id}';`),'1');assert.equal(sql(service,`SELECT count(*) FROM event_history WHERE event_id='${id}';`),'1');}
console.log('PASS duplicate event deduplication and worker restart');
console.log('Infrastructure smoke passed. This does not verify any assessment business scenario.');


