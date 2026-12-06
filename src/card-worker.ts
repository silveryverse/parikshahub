import {existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {db,migrate} from './db.js';
import {cardStorage,cardFileStorage,ensureCardBuckets} from './card-storage.js';
import {GetObjectCommand,PutObjectCommand} from '@aws-sdk/client-s3';
import {renderCard} from './card-pdf.js';
import {event,retryDelay} from './contracts.js';
interface Card {id:string;run_id:string;candidate_id:string;profile_version:number;version:number;name:string;photo_key:string|null;centre:string|null;sitting:string|null;attempts:number;created_at:Date}
interface Outcome {id:string;status:'ready'|'revoked'|'queued'|'failed';objectKey:string|null;bytes:number|null;etag:string|null;sha256:string|null;delay:number;error:string|null;card:Card}
const urgent=process.env.CARD_LANE==='urgent';
const scope=process.env.CARD_RUN_ID;if(scope&&!/^[a-f0-9-]{36}$/.test(scope))throw Error('Invalid CARD_RUN_ID');
function bounded(name:string,fallback:number,max:number){const value=Number(process.env[name] ?? fallback);if(!Number.isInteger(value)||value<1||value>max)throw Error(`Invalid ${name}`);return value;}
const batchSize=bounded('CARD_BATCH_SIZE',urgent?5:20,100),concurrency=bounded('CARD_CONCURRENCY',urgent?2:4,16);
const photos=new Map<string,Promise<Buffer>>();
async function photo(key:string){let cached=photos.get(key);if(cached){photos.delete(key);photos.set(key,cached);return cached;}cached=(async()=>{try{const source=await cardStorage.send(new GetObjectCommand({Bucket:'candidate-photos',Key:key}));return Buffer.from(await source.Body!.transformToByteArray());}catch(e){photos.delete(key);throw e;}})();photos.set(key,cached);while(photos.size>128)photos.delete(photos.keys().next().value!);return cached;}
let stopping=false,objects=0,completed=0;
process.once('SIGTERM',()=>{stopping=true;});process.once('SIGINT',()=>{stopping=true;});
async function generate(card:Card):Promise<Outcome>{
 const base={id:card.id,objectKey:null,bytes:null,etag:null,sha256:null,delay:0,error:null,card};
 if(card.version!==card.profile_version)return {...base,status:'revoked'};
 try{
  if(!card.photo_key||!card.centre||!card.sitting)throw Error('Missing immutable card photo/destination');
  const pdf=await renderCard({id:card.id,name:card.name,candidateId:card.candidate_id,centre:card.centre,sitting:card.sitting,photo:await photo(card.photo_key),issuedAt:card.created_at,verificationUrl:`${process.env.PUBLIC_EXAMS_URL ?? 'http://localhost:3002'}/api/cards/verify/${card.id}`});
  const key=`${card.run_id}/${card.id}.pdf`;const result=await cardFileStorage.send(new PutObjectCommand({Bucket:'admit-cards',Key:key,Body:pdf,ContentType:'application/pdf'}));if(!result.ETag)throw Error('Object store did not acknowledge an ETag');
  objects++;if(objects===1||objects%1000===0)console.log(JSON.stringify({message:'card-object-written',cardId:card.id,runId:card.run_id,lane:urgent?'urgent':'bulk',workerObjects:objects}));
  const pause=Number(process.env.CARD_TEST_PAUSE_MS ?? 0);if(pause&&(!process.env.CARD_TEST_PAUSE_FILE||existsSync(process.env.CARD_TEST_PAUSE_FILE))){console.log(JSON.stringify({message:'card-test-paused-after-upload',cardId:card.id,runId:card.run_id}));await new Promise(r=>setTimeout(r,pause));}
  return {...base,status:'ready',objectKey:key,bytes:pdf.length,etag:result.ETag,sha256:createHash('sha256').update(pdf).digest('hex')};
 }catch(error){const attempts=card.attempts+1;console.error(JSON.stringify({message:'card-generation-error',cardId:card.id,attempts,terminal:attempts>=3,error:String(error)}));return {...base,status:attempts>=3?'failed':'queued',delay:retryDelay(card.attempts),error:String(error)};}
}
await migrate();await ensureCardBuckets();
while(!stopping){const client=await db.connect();try{
 await client.query('BEGIN');
 const rows=await client.query(`WITH picked AS MATERIALIZED (SELECT * FROM admit_cards WHERE status='queued' AND next_attempt_at<=now() AND ${scope?'run_id=$2 AND ':''}${urgent?'priority>0':'priority=0'} ORDER BY priority DESC,next_attempt_at,id LIMIT $1 FOR UPDATE SKIP LOCKED) SELECT c.*,p.name,p.photo_key,p.version FROM picked c JOIN LATERAL (SELECT name,photo_key,version FROM card_profiles WHERE candidate_id=c.candidate_id OFFSET 0) p ON true`,scope?[batchSize,scope]:[batchSize]);
 if(!rows.rowCount){await client.query('ROLLBACK');await new Promise(r=>setTimeout(r,300));continue;}
 const results:Outcome[]=new Array(rows.rows.length);let next=0;
 await Promise.all(Array.from({length:Math.min(concurrency,rows.rows.length)},async()=>{for(;;){const index=next++;if(index>=rows.rows.length)return;results[index]=await generate(rows.rows[index]);}}));
 const updates=results.map(({card,...result})=>result);
 await client.query(`UPDATE admit_cards c SET status=x.status,object_key=coalesce(x."objectKey",c.object_key),object_bytes=coalesce(x.bytes,c.object_bytes),object_etag=coalesce(x.etag,c.object_etag),object_sha256=coalesce(x.sha256,c.object_sha256),attempts=c.attempts+CASE WHEN x.status='revoked' THEN 0 ELSE 1 END,next_attempt_at=clock_timestamp()+x.delay*interval '1 millisecond',error=x.error FROM jsonb_to_recordset($1::jsonb) AS x(id uuid,status text,"objectKey" text,bytes integer,etag text,sha256 text,delay integer,error text) WHERE c.id=x.id`,[JSON.stringify(updates)]);
 const retried=results.filter(r=>r.error);if(retried.length)await client.query(`INSERT INTO card_retry_history(card_id,attempt,failed_at,next_attempt_at,terminal,error) SELECT c.id,c.attempts,c.next_attempt_at-x.delay*interval '1 millisecond',CASE WHEN c.status='failed' THEN NULL ELSE c.next_attempt_at END,c.status='failed',x.error FROM admit_cards c JOIN jsonb_to_recordset($1::jsonb) AS x(id uuid,delay integer,error text) ON x.id=c.id ON CONFLICT DO NOTHING`,[JSON.stringify(retried.map(r=>({id:r.id,delay:r.delay,error:r.error})))]);
 const failed=results.filter(r=>r.status==='failed');if(failed.length)await client.query(`INSERT INTO card_failures(card_id,reason) SELECT x.id,x.error FROM jsonb_to_recordset($1::jsonb) AS x(id uuid,error text) ON CONFLICT(card_id) DO UPDATE SET reason=EXCLUDED.reason,failed_at=now()`,[JSON.stringify(failed.map(r=>({id:r.id,error:r.error})))]);
 const events=results.filter(r=>r.status==='ready'||r.status==='failed').map(r=>{const message=event(r.status==='ready'?'AdmitCardReady':'AdmitCardFailed',r.id,{runId:r.card.run_id,candidateId:r.card.candidate_id,profileVersion:r.card.profile_version,...(r.status==='failed'?{attempts:r.card.attempts+1,reason:r.error}:{})},r.card.run_id);return {id:message.eventId,body:message};});
 if(events.length)await client.query('INSERT INTO outbox(id,body) SELECT id,body FROM jsonb_to_recordset($1::jsonb) AS x(id uuid,body jsonb)',[JSON.stringify(events)]);
 await client.query('COMMIT');completed+=results.filter(r=>r.status==='ready').length;
}catch(error){await client.query('ROLLBACK');console.error(error);await new Promise(r=>setTimeout(r,1000));}finally{client.release();}}
console.log(JSON.stringify({message:'card-worker-stopped',completed}));await db.end();cardStorage.destroy();cardFileStorage.destroy();



