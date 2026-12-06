import {Router} from 'express';
import {z} from 'zod';
import {createHash} from 'node:crypto';
import {PutObjectCommand} from '@aws-sdk/client-s3';
import {cardStorage as storage} from './card-storage.js';
import {db} from './db.js';
import {generateSheet,extractSheet,Response} from './scoring-engine.js';
export const scoringSimulator=Router();
scoringSimulator.post('/simulator/scoring-cohort',async(req,res)=>{
 if(process.env.ENABLE_SCORING_SIMULATOR!=='true'){res.sendStatus(404);return;}
 if(req.headers.authorization!==`Bearer ${process.env.DEMO_TOKEN ?? 'local-demo-token'}`){res.sendStatus(401);return;}
 const input=z.object({examId:z.string().min(1).max(100),count:z.number().int().min(9).max(300000)}).parse(req.body);
 const fixtures=[];for(const option of ['A','B',null] as Response[]){const image=generateSheet(Array(150).fill(option));const checksum=createHash('sha256').update(image).digest('hex');const key=`simulator/${checksum}.png`;await storage.send(new PutObjectCommand({Bucket:'answer-sheets',Key:key,Body:image,ContentType:'image/png'}));fixtures.push({checksum,key,bytes:image.length,responses:extractSheet(image)});}
 const client=await db.connect();try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[input.examId]);const existing=await client.query('SELECT 1 FROM answer_sheets WHERE exam_id=$1 LIMIT 1',[input.examId]);if(existing.rowCount){await client.query('ROLLBACK');res.status(409).json({error:'Use a fresh exam ID'});return;}
 for(const [category,f] of fixtures.entries()){
 await client.query(`INSERT INTO answer_sheets(id,exam_id,sitting,candidate_id,checksum,expected_bytes,expected_chunks,status,object_key) SELECT gen_random_uuid(),$1,((i/3)%3+1)::text,'sim-'||lpad(i::text,7,'0'),$2,$3,1,'ingested',$4 FROM generate_series(0,$5::int-1) i WHERE i%3=$6`,[input.examId,f.checksum,f.bytes,f.key,input.count,category]);
 await client.query(`INSERT INTO sheet_answers(sheet_id,responses,method,image_checksum) SELECT id,$2,'simulator-grid-v1',$3 FROM answer_sheets WHERE exam_id=$1 AND checksum=$3`,[input.examId,JSON.stringify(f.responses),f.checksum]);
 }
 await client.query('COMMIT');res.status(201).json({count:input.count,examId:input.examId,fixture:'Three generated images, responses extracted from their pixels; upload path bypassed'});
 }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
});
