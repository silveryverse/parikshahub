import { processPublication } from './publication.js';
import {projectApplication} from './application-projection.js';
import { exportPublication } from './publication-export.js';
import { db,migrate,service } from './db.js';
import { broker } from './broker.js';
import { envelope } from './contracts.js';
import { processScoring } from './scoring-jobs.js';
import { processAllocation } from './allocation-jobs.js';
await migrate(); const {connection,channel}=await broker();
let stopping=false;
const priority=process.env.WORK_PRIORITY ?? 'bulk';
if(!['bulk','urgent'].includes(priority))throw new Error('Invalid priority');
if(process.env.WORK_KIND==='outbox'){
 while(!stopping){
  const client=await db.connect();
  try{await client.query('BEGIN');const rows=await client.query("SELECT id,body FROM outbox WHERE published_at IS NULL ORDER BY CASE WHEN body->>'eventType'='AdmitCardReady' THEN 1 ELSE 0 END,created_at,id LIMIT 50 FOR UPDATE SKIP LOCKED");
   for(const row of rows.rows){channel.publish('domain',`${service}.bulk`,Buffer.from(JSON.stringify(row.body)),{persistent:true,messageId:row.id});await channel.waitForConfirms();await client.query('UPDATE outbox SET published_at=now() WHERE id=$1',[row.id]);}
   await client.query('COMMIT');
  }catch(error){await client.query('ROLLBACK');console.error(error);}finally{client.release();}
  await new Promise(resolve=>setTimeout(resolve,500));
 }
}else{
 await channel.consume(`${service}.${priority}`,async message=>{
  if(!message)return;
  let parsed;try{parsed=envelope.parse(JSON.parse(message.content.toString()));}catch(error){console.error(JSON.stringify({service,message:'invalid event',error:String(error)}));channel.nack(message,false,false);return;}
  // Card readiness is consumed by publication/notification projections only.
  // Other services have no side effect to deduplicate and do not retain redundant copies.
  if(parsed.eventType==='AdmitCardReady'&&service!=='publication'){channel.ack(message);return;}
  const client=await db.connect();
  try{await client.query('BEGIN');const inserted=await client.query('INSERT INTO inbox(consumer,event_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING event_id',[`${service}.${priority}`,parsed.eventId]);
   if(inserted.rowCount){if(service==='exams')await projectApplication(client,parsed);if(service==='publication')await processPublication(client,parsed);if(service==='scoring')await exportPublication(client,parsed);if(service==='scoring')await processScoring(client,parsed);if(service==='exams')await processAllocation(client,parsed);await client.query('INSERT INTO event_history(event_id,body) VALUES($1,$2) ON CONFLICT DO NOTHING',[parsed.eventId,parsed]);}
   await client.query('COMMIT');channel.ack(message);
  }catch(error){await client.query('ROLLBACK');console.error(error);channel.nack(message,false,false);}finally{client.release();}
 });
}
async function stop(){stopping=true;await channel.close();await connection.close();await db.end();process.exit(0);}
process.on('SIGTERM',stop);process.on('SIGINT',stop);




