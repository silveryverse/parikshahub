import {Router} from 'express';
import {createHash,randomUUID} from 'node:crypto';
import {z} from 'zod';
import type {PoolClient} from 'pg';
import {db} from './db.js';
import {event,Event} from './contracts.js';
import {allocate,AllocationError,Applicant,Capacity} from './allocation.js';
const applicant=z.object({id:z.string().min(1),appliedAt:z.number().finite(),preferences:z.array(z.string().min(1)).length(3),groundFloor:z.boolean(),scribe:z.boolean()});
const capacity=z.object({id:z.string().min(1),district:z.string().min(1),centre:z.string().min(1),sitting:z.string().min(1),seats:z.number().int().nonnegative(),groundFloor:z.number().int().nonnegative(),scribes:z.number().int().nonnegative()});
export const allocations=Router();
allocations.use((req,res,next)=>{if(req.headers.authorization!==`Bearer ${process.env.DEMO_TOKEN ?? 'local-demo-token'}`){res.sendStatus(401);return;}next();});
allocations.post('/allocation/snapshots',async(req,res)=>{const input=z.object({examId:z.string().min(1),applicants:z.array(applicant).max(900000),capacities:z.array(capacity).max(10000)}).parse(req.body);const id=randomUUID();await db.query('INSERT INTO allocation_snapshots(id,exam_id,input) VALUES($1,$2,$3)',[id,input.examId,input]);res.status(201).json({id});});
allocations.post('/allocation/uploads',async(req,res)=>{const input=z.object({examId:z.string().min(1),expectedApplicants:z.number().int().min(1).max(900000),capacities:z.array(capacity).max(10000)}).parse(req.body);const id=randomUUID();await db.query('INSERT INTO allocation_snapshots(id,exam_id,input,sealed,expected_applicants) VALUES($1,$2,$3,false,$4)',[id,input.examId,{capacities:input.capacities},input.expectedApplicants]);res.status(201).json({id});});
allocations.put('/allocation/uploads/:id/chunks/:index',async(req,res)=>{const id=z.uuid().parse(req.params.id);const index=z.coerce.number().int().min(0).max(899999).parse(req.params.index);const body=z.array(applicant).min(1).max(2000).parse(req.body);const digest=createHash('sha256').update(JSON.stringify(body)).digest('hex');const client=await db.connect();try{await client.query('BEGIN');const parent=await client.query('SELECT sealed FROM allocation_snapshots WHERE id=$1 FOR UPDATE',[id]);if(!parent.rowCount){await client.query('ROLLBACK');res.sendStatus(404);return;}const old=await client.query('SELECT digest FROM allocation_chunks WHERE snapshot_id=$1 AND chunk_index=$2',[id,index]);if(old.rowCount){await client.query('ROLLBACK');res.status(old.rows[0].digest===digest?200:409).json({digest:old.rows[0].digest});return;}if(parent.rows[0].sealed){await client.query('ROLLBACK');res.sendStatus(409);return;}await client.query('INSERT INTO allocation_chunks VALUES($1,$2,$3,$4)',[id,index,JSON.stringify(body),digest]);await client.query('COMMIT');res.json({digest});}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}});
allocations.post('/allocation/uploads/:id/seal',async(req,res)=>{const id=z.uuid().parse(req.params.id);const client=await db.connect();try{await client.query('BEGIN');const parent=await client.query('SELECT * FROM allocation_snapshots WHERE id=$1 FOR UPDATE',[id]);if(!parent.rowCount){await client.query('ROLLBACK');res.sendStatus(404);return;}const chunks=await client.query('SELECT count(*)::int AS chunks, min(chunk_index) AS first,max(chunk_index) AS last,coalesce(sum(jsonb_array_length(body)),0)::int AS applicants FROM allocation_chunks WHERE snapshot_id=$1',[id]);const counts=chunks.rows[0];if(counts.applicants!==parent.rows[0].expected_applicants||counts.first!==0||counts.last!==counts.chunks-1){await client.query('ROLLBACK');res.status(409).json({error:'Missing chunks or applicant count mismatch',...counts});return;}await client.query('UPDATE allocation_snapshots SET sealed=true WHERE id=$1',[id]);await client.query('COMMIT');res.json({sealed:true,...counts});}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}});
allocations.get('/allocation/runs/:id/assignments',async(req,res)=>{const id=z.uuid().parse(req.params.id);const after=z.string().parse(req.query.after ?? '');const rows=await db.query("SELECT a.* FROM allocation_assignments a JOIN allocation_runs r ON r.id=a.run_id WHERE a.run_id=$1 AND r.status='complete' AND a.candidate_id > $2 ORDER BY a.candidate_id LIMIT 2000",[id,after]);res.json({assignments:rows.rows,next:rows.rows.at(-1)?.candidate_id ?? null});});
allocations.post('/allocation/runs',async(req,res)=>{const {snapshotId}=z.object({snapshotId:z.uuid()}).parse(req.body);const client=await db.connect();try{await client.query('BEGIN');const snapshot=await client.query('SELECT id FROM allocation_snapshots WHERE id=$1 AND sealed=true',[snapshotId]);if(!snapshot.rowCount){await client.query('ROLLBACK');res.sendStatus(404);return;}const id=randomUUID();const row=await client.query('INSERT INTO allocation_runs(id,snapshot_id) VALUES($1,$2) ON CONFLICT(snapshot_id) DO NOTHING RETURNING id',[id,snapshotId]);if(row.rowCount){const message=event('AllocationRequested',id,{snapshotId});await client.query('INSERT INTO outbox(id,body) VALUES($1,$2)',[message.eventId,message]);}const run=await client.query('SELECT id,status FROM allocation_runs WHERE snapshot_id=$1',[snapshotId]);await client.query('COMMIT');res.status(202).json(run.rows[0]);}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}});
allocations.get('/allocation/runs/:id',async(req,res)=>{const rows=await db.query('SELECT id,snapshot_id,status,digest,error FROM allocation_runs WHERE id=$1',[z.uuid().parse(req.params.id)]);res.status(rows.rowCount?200:404).json(rows.rows[0] ?? {});});
allocations.get('/allocation/active/:examId',async(req,res)=>{const rows=await db.query('SELECT r.id,r.digest,r.result FROM active_allocations a JOIN allocation_runs r ON r.id=a.run_id WHERE a.exam_id=$1',[req.params.examId]);res.status(rows.rowCount?200:404).json(rows.rows[0] ?? {});});
export async function processAllocation(client:PoolClient,message:Event){
 if(message.eventType!=='AllocationRequested')return;
 const rows=await client.query('SELECT r.*,s.exam_id,s.input FROM allocation_runs r JOIN allocation_snapshots s ON s.id=r.snapshot_id WHERE r.id=$1 FOR UPDATE OF r',[message.aggregateId]);
 if(!rows.rowCount||rows.rows[0].status!=='queued')return;
 const run=rows.rows[0];
 // Serialize competing activations for the same exam. First completed plan wins;
 // replacement requires the later relocation workflow, never a silent overwrite.
 await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[run.exam_id]);
 const existing=await client.query('SELECT run_id FROM active_allocations WHERE exam_id=$1',[run.exam_id]);
 if(existing.rowCount){await client.query("UPDATE allocation_runs SET status='failed',error='Exam already has an active plan' WHERE id=$1",[run.id]);return;}
 try{
  let applicants=run.input.applicants as Applicant[] | undefined;
 if(!applicants){applicants=[];const chunks=await client.query('SELECT body FROM allocation_chunks WHERE snapshot_id=$1 ORDER BY chunk_index',[run.snapshot_id]);for(const chunk of chunks.rows)for(const a of chunk.body)applicants.push(a);}
 console.log(JSON.stringify({message:'allocation-computing',runId:run.id,candidates:applicants.length}));
 const plan=allocate(applicants,run.input.capacities as Capacity[]);
 for(let offset=0;offset<plan.assignments.length;offset+=2000){
  await client.query(`INSERT INTO allocation_assignments(run_id,candidate_id,capacity_id,ground_floor,scribe,preference) SELECT $1,x."candidateId",x."capacityId",x."groundFloor",x.scribe,x.preference FROM jsonb_to_recordset($2::jsonb) AS x("candidateId" text,"capacityId" text,"groundFloor" boolean,scribe boolean,preference integer)`,[run.id,JSON.stringify(plan.assignments.slice(offset,offset+2000))]);
  if(offset===0){console.log(JSON.stringify({message:'allocation-first-batch-written',runId:run.id}));const pause=Number(process.env.ALLOCATION_TEST_PAUSE_MS ?? 0);if(pause>0)await new Promise(resolve=>setTimeout(resolve,pause));}
 }
 const result=run.input.applicants?plan:{digest:plan.digest,usage:plan.usage,candidates:plan.assignments.length};
 await client.query("UPDATE allocation_runs SET status='complete',digest=$2,result=$3 WHERE id=$1",[run.id,plan.digest,result]);
 await client.query('INSERT INTO active_allocations(exam_id,run_id) VALUES($1,$2)',[run.exam_id,run.id]);
 await client.query('INSERT INTO allocation_capacity_details(run_id,capacity_id,centre,sitting) SELECT $1,c.id,c.centre,c.sitting FROM jsonb_to_recordset($2::jsonb) AS c(id text,centre text,sitting text) ON CONFLICT DO NOTHING',[run.id,JSON.stringify(run.input.capacities)]);
 const completed=event('AllocationActivated',run.id,{examId:run.exam_id,snapshotId:run.snapshot_id,digest:plan.digest,candidates:plan.assignments.length},message.correlationId);
 completed.causationId=message.eventId;
 await client.query('INSERT INTO outbox(id,body) VALUES($1,$2)',[completed.eventId,completed]);
 }catch(error){if(!(error instanceof AllocationError))throw error;await client.query("UPDATE allocation_runs SET status='failed',error=$2 WHERE id=$1",[run.id,error.message]);}
}


