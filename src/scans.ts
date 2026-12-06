import {Router} from 'express';
import {z} from 'zod';
import {createHash,randomUUID} from 'node:crypto';
import {PNG} from 'pngjs';
import {CreateBucketCommand,PutObjectCommand,GetObjectCommand} from '@aws-sdk/client-s3';
import {cardStorage as storage} from './card-storage.js';
import {db} from './db.js';
import {event} from './contracts.js';
const hash=(bytes:Buffer|string)=>createHash('sha256').update(bytes).digest('hex');
export async function ensureScanStorage(){try{await storage.send(new CreateBucketCommand({Bucket:'answer-sheets'}));}catch(e){if(!['BucketAlreadyOwnedByYou','BucketAlreadyExists'].includes((e as Error).name))throw e;}}
const descriptor=z.object({examId:z.string().min(1).max(100),sitting:z.string().min(1).max(100),candidateId:z.string().min(1).max(100),checksum:z.string().regex(/^[a-f0-9]{64}$/),bytes:z.number().int().min(1).max(16*1024*1024),chunks:z.number().int().min(1).max(64)});
export const scans=Router();
scans.use((req,res,next)=>{if(req.headers.authorization!==`Bearer ${process.env.DEMO_TOKEN ?? 'local-demo-token'}`){res.sendStatus(401);return;}next();});
scans.post('/scans/batches',async(req,res)=>{
 const input=z.object({batchId:z.string().min(1).max(100),hubId:z.string().min(1).max(100),sheets:z.array(descriptor).min(1).max(100)}).parse(req.body);
 input.sheets.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
 const identities=input.sheets.map(s=>JSON.stringify([s.examId,s.sitting,s.candidateId]));
 if(new Set(identities).size!==identities.length){res.status(400).json({error:'Duplicate sheet identity in manifest'});return;}
 const digest=hash(JSON.stringify(input.sheets));const client=await db.connect();
 try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[input.batchId]);
 const old=await client.query('SELECT * FROM scan_batches WHERE external_id=$1',[input.batchId]);
 if(old.rowCount&&old.rows[0].manifest_hash!==digest){await client.query('ROLLBACK');res.status(409).json({error:'Conflicting batch manifest'});return;}
 const id=old.rows[0]?.id ?? randomUUID();
 if(!old.rowCount)await client.query('INSERT INTO scan_batches VALUES($1,$2,$3,$4)',[id,input.batchId,digest,JSON.stringify(input.sheets)]);
 for(const examId of [...new Set(input.sheets.map(s=>s.examId))].sort())await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['scoring-exam:'+examId]);
 for(const sheet of input.sheets){const sealed=await client.query('SELECT 1 FROM scoring_exam_seals WHERE exam_id=$1',[sheet.examId]);if(sealed.rowCount){const existing=await client.query('SELECT 1 FROM answer_sheets WHERE exam_id=$1 AND sitting=$2 AND candidate_id=$3',[sheet.examId,sheet.sitting,sheet.candidateId]);if(!existing.rowCount){await client.query('ROLLBACK');res.status(409).json({error:'Exam sealed for publication; late sheet requires review'});return;}}const rows=await client.query('INSERT INTO answer_sheets(id,exam_id,sitting,candidate_id,checksum,expected_bytes,expected_chunks) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(exam_id,sitting,candidate_id) DO UPDATE SET candidate_id=EXCLUDED.candidate_id RETURNING *',[randomUUID(),sheet.examId,sheet.sitting,sheet.candidateId,sheet.checksum,sheet.bytes,sheet.chunks]);const stored=rows.rows[0];if(stored.checksum!==sheet.checksum||stored.expected_bytes!==sheet.bytes||stored.expected_chunks!==sheet.chunks){await client.query('ROLLBACK');res.status(409).json({error:'Conflicting scan for candidate; existing evidence retained',sheetId:stored.id});return;}await client.query('INSERT INTO scan_batch_sheets VALUES($1,$2) ON CONFLICT DO NOTHING',[id,stored.id]);}
 await client.query('INSERT INTO scan_batch_hubs VALUES($1,$2) ON CONFLICT DO NOTHING',[id,input.hubId]);
 await client.query('COMMIT');const sheets=await db.query('SELECT s.* FROM answer_sheets s JOIN scan_batch_sheets b ON b.sheet_id=s.id WHERE b.batch_id=$1 ORDER BY s.candidate_id',[id]);res.status(201).json({id,sheets:sheets.rows});
 }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
});
scans.get('/scans/sheets/:id',async(req,res)=>{const id=z.uuid().parse(req.params.id);const rows=await db.query('SELECT * FROM answer_sheets WHERE id=$1',[id]);if(!rows.rowCount){res.sendStatus(404);return;}const chunks=await db.query('SELECT chunk_index,checksum,bytes FROM sheet_chunks WHERE sheet_id=$1 ORDER BY chunk_index',[id]);res.json({...rows.rows[0],chunks:chunks.rows});});
scans.put('/scans/sheets/:id/chunks/:index',async(req,res)=>{
 const id=z.uuid().parse(req.params.id);const index=z.coerce.number().int().min(0).max(63).parse(req.params.index);const input=z.object({dataBase64:z.string().min(1).max(350000),checksum:z.string().regex(/^[a-f0-9]{64}$/)}).parse(req.body);const bytes=Buffer.from(input.dataBase64,'base64');
 if(bytes.length>256*1024||hash(bytes)!==input.checksum){res.status(400).json({error:'Chunk checksum or size invalid'});return;}
 const client=await db.connect();try{await client.query('BEGIN');const sheet=await client.query('SELECT * FROM answer_sheets WHERE id=$1 FOR UPDATE',[id]);if(!sheet.rowCount){await client.query('ROLLBACK');res.sendStatus(404);return;}if(index>=sheet.rows[0].expected_chunks){await client.query('ROLLBACK');res.sendStatus(400);return;}
 const old=await client.query('SELECT checksum FROM sheet_chunks WHERE sheet_id=$1 AND chunk_index=$2',[id,index]);if(old.rowCount){await client.query('ROLLBACK');res.status(old.rows[0].checksum===input.checksum?200:409).json({stored:old.rows[0].checksum===input.checksum});return;}
 if(sheet.rows[0].status!=='uploading'){await client.query('ROLLBACK');res.sendStatus(409);return;}
 const key=`chunks/${id}/${index}-${input.checksum}`;await storage.send(new PutObjectCommand({Bucket:'answer-sheets',Key:key,Body:bytes}));await client.query('INSERT INTO sheet_chunks VALUES($1,$2,$3,$4,$5)',[id,index,input.checksum,key,bytes.length]);await client.query('COMMIT');res.json({stored:true});
 }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
});
scans.post('/scans/sheets/:id/complete',async(req,res)=>{
 const id=z.uuid().parse(req.params.id);const client=await db.connect();try{await client.query('BEGIN');const rows=await client.query('SELECT * FROM answer_sheets WHERE id=$1 FOR UPDATE',[id]);if(!rows.rowCount){await client.query('ROLLBACK');res.sendStatus(404);return;}const sheet=rows.rows[0];if(sheet.status!=='uploading'){await client.query('ROLLBACK');res.json({status:sheet.status});return;}
 const chunks=await client.query('SELECT * FROM sheet_chunks WHERE sheet_id=$1 ORDER BY chunk_index',[id]);if(chunks.rowCount!==sheet.expected_chunks||chunks.rows.some((c,i)=>c.chunk_index!==i)||chunks.rows.reduce((sum,c)=>sum+c.bytes,0)!==sheet.expected_bytes){await client.query('ROLLBACK');res.status(409).json({error:'Upload incomplete',receivedChunks:chunks.rowCount});return;}
 const parts:Buffer[]=[];for(const c of chunks.rows){const object=await storage.send(new GetObjectCommand({Bucket:'answer-sheets',Key:c.object_key}));const bytes=Buffer.from(await object.Body!.transformToByteArray());if(hash(bytes)!==c.checksum)throw new Error('Stored chunk checksum mismatch');parts.push(bytes);}const image=Buffer.concat(parts);
 if(hash(image)!==sheet.checksum){await client.query('ROLLBACK');res.status(409).json({error:'Full image checksum mismatch'});return;}
 let error:string|null=null;try{if(image.length<24||image.readUInt32BE(16)>4096||image.readUInt32BE(20)>4096||image.readUInt32BE(16)*image.readUInt32BE(20)>16000000)throw new Error('Unsupported PNG dimensions');PNG.sync.read(image,{checkCRC:true});}catch(e){error=String(e);}
 const key=`images/${id}/${sheet.checksum}.png`;await storage.send(new PutObjectCommand({Bucket:'answer-sheets',Key:key,Body:image,ContentType:'image/png'}));const status=error?'review_corrupt':'ingested';
 await client.query('UPDATE answer_sheets SET status=$2,object_key=$3,error=$4 WHERE id=$1',[id,status,key,error]);const message=event(error?'SheetReviewRequired':'SheetIngested',id,{examId:sheet.exam_id,sitting:sheet.sitting,candidateId:sheet.candidate_id,checksum:sheet.checksum,objectKey:key,reason:error});await client.query('INSERT INTO outbox(id,body) VALUES($1,$2)',[message.eventId,message]);await client.query('COMMIT');res.json({status});
 }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
});
scans.get('/scans/review',async(_req,res)=>{const rows=await db.query("SELECT id,exam_id,sitting,candidate_id,error FROM answer_sheets WHERE status='review_corrupt' ORDER BY id LIMIT 100");res.json({sheets:rows.rows});});

