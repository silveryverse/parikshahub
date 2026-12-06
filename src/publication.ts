import {staffGuard} from './staff-auth.js';
import {candidateGuard} from './candidate-auth.js';
import { resultBody,cacheStatus,clearLocalResultCache } from './result-cache.js';
import {Router} from 'express';
import {randomUUID,createHash} from 'node:crypto';
import {z} from 'zod';
import type {PoolClient} from 'pg';
import {db} from './db.js';
import {event,Event} from './contracts.js';
import {resultToken,verifyResultToken} from './result-auth.js';
export const publications=Router();
publications.post('/candidate/result-access',candidateGuard,(req,res)=>{const input=z.object({examId:z.string().min(1).max(100)}).strict().parse(req.body);res.json({token:resultToken(input.examId,res.locals.candidateId),candidateId:res.locals.candidateId,expiresInSeconds:3600});});
publications.get('/results/:examId/:candidateId',async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');
 const token=String(req.headers.authorization ?? '').replace(/^Bearer /,'');
 if(!verifyResultToken(token,String(req.params.examId),String(req.params.candidateId))){res.sendStatus(401);return;}
 // The database release gate is checked on EVERY request, including warm-cache hits.
 const rows=await db.query(`SELECT p.id,p.revision,p.reason,p.release_at FROM result_publications p WHERE p.exam_id=$1 AND p.status='ready' AND p.release_at<=(SELECT coalesce(override_time,clock_timestamp()) FROM publication_clock WHERE id=1) ORDER BY p.revision DESC LIMIT 2`,[req.params.examId]);
 if(!rows.rowCount){res.status(404).json({status:'not_released'});return;}
 const [body,previousBody]=await Promise.all([resultBody(rows.rows[0].id,String(req.params.candidateId)),rows.rows[1]?resultBody(rows.rows[1].id,String(req.params.candidateId)):Promise.resolve(null)]);
 if(!body){res.status(404).json({status:'no_result'});return;}
 const current={...rows.rows[0],body};const previous=rows.rows[1]&&previousBody?{...rows.rows[1],body:previousBody}:null;
 res.json({...current,previous:previous?{revision:previous.revision,rawQuarters:previous.body.rawQuarters,normalised:previous.body.normalised,rank:previous.body.rank}:null,changes:previous?body.questionQuarters.map((value:number,index:number)=>({question:index+1,before:previous.body.questionQuarters[index],after:value})).filter((x:{before:number;after:number})=>x.before!==x.after):[]});
});
publications.use(staffGuard);
publications.get('/result-cache/status',(_req,res)=>res.json(cacheStatus()));
publications.post('/result-cache/clear',(_req,res)=>{clearLocalResultCache();res.json({cleared:true});});
publications.post('/result-access',async(req,res)=>{const input=z.object({examId:z.string().min(1),candidateId:z.string().min(1)}).parse(req.body);res.json({token:resultToken(input.examId,input.candidateId),expiresInSeconds:3600});});
publications.post('/publications',async(req,res)=>{const input=z.object({examId:z.string().min(1),runId:z.uuid(),releaseAt:z.iso.datetime(),reason:z.string().min(1)}).parse(req.body);const client=await db.connect();try{await client.query('BEGIN');const clock=await client.query('SELECT coalesce(override_time,clock_timestamp()) AS now FROM publication_clock WHERE id=1');if(new Date(input.releaseAt)<=clock.rows[0].now){await client.query('ROLLBACK');res.status(409).json({error:'Release time must be in the future'});return;}await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[input.examId]);const version=await client.query('SELECT coalesce(max(revision),0)+1 AS n FROM result_publications WHERE exam_id=$1',[input.examId]);const id=randomUUID();await client.query('INSERT INTO result_publications(id,exam_id,run_id,revision,reason,release_at) VALUES($1,$2,$3,$4,$5,$6)',[id,input.examId,input.runId,version.rows[0].n,input.reason,input.releaseAt]);const message=event('PublicationRequested',id,{examId:input.examId,runId:input.runId});await client.query('INSERT INTO outbox(id,body) VALUES($1,$2)',[message.eventId,message]);await client.query('COMMIT');res.status(202).json({id,revision:version.rows[0].n});}catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}});
publications.get('/publications/:id',async(req,res)=>{const rows=await db.query('SELECT id,exam_id,run_id,revision,reason,release_at,status,error FROM result_publications WHERE id=$1',[z.uuid().parse(req.params.id)]);res.status(rows.rowCount?200:404).json(rows.rows[0] ?? {});});
publications.post('/publication-clock',async(req,res)=>{if(process.env.ENABLE_PUBLICATION_CLOCK!=='true'){res.sendStatus(404);return;}const input=z.object({now:z.iso.datetime().nullable()}).parse(req.body);await db.query('UPDATE publication_clock SET override_time=$1 WHERE id=1',[input.now]);res.json({now:input.now});});
const rowSchema=z.object({candidateId:z.string().min(1),rawQuarters:z.number().int(),wrong:z.number().int().nonnegative(),normalised:z.string(),rank:z.number().int().positive(),questionQuarters:z.array(z.number().int()).length(150),sheetId:z.uuid(),checksum:z.string().length(64),keyId:z.uuid(),normalisationVersion:z.string()});
async function tryPrepare(client:PoolClient,id:string){
 const pubs=await client.query('SELECT * FROM result_publications WHERE id=$1 FOR UPDATE',[id]);const pub=pubs.rows[0];if(!pub||pub.status!=='preparing'||!pub.manifest)return;
 const manifest=pub.manifest;const chunks=await client.query('SELECT * FROM publication_chunks WHERE publication_id=$1 ORDER BY chunk_index',[id]);
 if(chunks.rowCount!==manifest.hashes.length)return;
 if(chunks.rows.some((c,i)=>c.chunk_index!==i||c.checksum!==manifest.hashes[i])){await client.query("UPDATE result_publications SET status='rejected',error='Snapshot checksum mismatch' WHERE id=$1",[id]);return;}
 const rows=chunks.rows.flatMap(c=>c.body);if(rows.length!==manifest.count||new Set(rows.map(r=>r.candidateId)).size!==manifest.count){await client.query("UPDATE result_publications SET status='rejected',error='Snapshot count or unique candidate mismatch' WHERE id=$1",[id]);return;}
 for(const c of chunks.rows)await client.query(`INSERT INTO result_rows(publication_id,candidate_id,body) SELECT $1,r->>'candidateId',r FROM jsonb_array_elements($2::jsonb) r`,[id,JSON.stringify(c.body)]);
 const deadline=await client.query('SELECT coalesce(override_time,clock_timestamp()) AS now FROM publication_clock WHERE id=1');if(pub.release_at<=deadline.rows[0].now){await client.query("UPDATE result_publications SET status='rejected',error='Missed preparation deadline' WHERE id=$1",[id]);return;}await client.query("UPDATE result_publications SET status='ready' WHERE id=$1",[id]);const ready=event('PublicationPrepared',id,{examId:pub.exam_id,revision:pub.revision,releaseAt:pub.release_at.toISOString()});await client.query('INSERT INTO outbox(id,body) VALUES($1,$2)',[ready.eventId,ready]);
}
export async function processPublication(client:PoolClient,message:Event){
 if(!['PublicationSnapshotChunk','PublicationSnapshotManifest','PublicationRejected'].includes(message.eventType))return;
 const id=z.uuid().parse(message.aggregateId);const locked=await client.query('SELECT status,run_id FROM result_publications WHERE id=$1 FOR UPDATE',[id]);if(!locked.rowCount||locked.rows[0].status!=='preparing')return;
 if(message.payload.runId!==locked.rows[0].run_id)throw Error('Publication source run mismatch');
 if(message.eventType==='PublicationRejected'){await client.query("UPDATE result_publications SET status='rejected',error=$2 WHERE id=$1",[id,String(message.payload.reason)]);return;}
 if(message.eventType==='PublicationSnapshotChunk'){
 const input=z.object({index:z.number().int().nonnegative().max(10000),rows:z.array(rowSchema).min(1).max(500),runId:z.uuid()}).parse(message.payload);const checksum=createHash('sha256').update(JSON.stringify(input.rows)).digest('hex');const old=await client.query('SELECT checksum FROM publication_chunks WHERE publication_id=$1 AND chunk_index=$2',[id,input.index]);if(old.rowCount&&old.rows[0].checksum!==checksum){await client.query("UPDATE result_publications SET status='rejected',error='Conflicting snapshot chunk' WHERE id=$1",[id]);return;}await client.query('INSERT INTO publication_chunks VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[id,input.index,JSON.stringify(input.rows),checksum]);
 }else{const manifest=z.object({runId:z.uuid(),count:z.number().int().positive(),hashes:z.array(z.string().length(64)).min(1)}).parse(message.payload);await client.query('UPDATE result_publications SET manifest=$2 WHERE id=$1',[id,manifest]);}
 await tryPrepare(client,id);
}


