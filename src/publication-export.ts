import type {PoolClient} from 'pg';
import {createHash} from 'node:crypto';
import {event,Event} from './contracts.js';
import {score} from './scoring-engine.js';
export async function exportPublication(client:PoolClient,message:Event){
 if(message.eventType!=='PublicationRequested')return;
 const id=message.aggregateId;const runId=String(message.payload.runId);const examId=String(message.payload.examId);
 await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['scoring-exam:'+examId]);
 const already=await client.query('SELECT 1 FROM publication_exports WHERE publication_id=$1',[id]);if(already.rowCount)return;
 const runs=await client.query('SELECT * FROM scoring_runs WHERE id=$1 AND exam_id=$2',[runId,examId]);const run=runs.rows[0];
 async function reject(reason:string){const failure=event('PublicationRejected',id,{runId,reason},message.correlationId);failure.causationId=message.eventId;await client.query('INSERT INTO outbox(id,body) VALUES($1,$2)',[failure.eventId,failure]);}
 if(!run||run.status!=='complete'){await reject('Scoring run is not complete');return;}
 const keys=await client.query('SELECT * FROM answer_keys WHERE id=ANY($1::uuid[])',[run.key_ids]);
 if(keys.rows.some(k=>!k.final)){await reject('Every sitting must use a final key');return;}
 const superseded=await client.query('SELECT 1 FROM answer_keys newer JOIN answer_keys used ON used.exam_id=newer.exam_id AND used.sitting=newer.sitting WHERE used.id=ANY($1::uuid[]) AND newer.final AND newer.version>used.version LIMIT 1',[run.key_ids]);if(superseded.rowCount){await reject('Run uses a superseded final key');return;}
 const count=await client.query('SELECT count(*)::int AS n FROM answer_sheets WHERE exam_id=$1',[examId]);
 const marks=await client.query(`SELECT count(*)::int AS n,count(DISTINCT s.candidate_id)::int AS candidates,count(d.candidate_id)::int AS dates FROM sheet_marks m JOIN answer_sheets s ON s.id=m.sheet_id LEFT JOIN candidate_birth_dates d ON d.exam_id=s.exam_id AND d.candidate_id=s.candidate_id WHERE m.run_id=$1 AND m.normalised IS NOT NULL`,[runId]);
 if(count.rows[0].n!==run.expected_sheets||marks.rows[0].n!==run.expected_sheets||marks.rows[0].candidates!==run.expected_sheets||marks.rows[0].dates!==run.expected_sheets){await reject('Incomplete cohort, duplicate candidate or missing birth date');return;}
 await client.query('INSERT INTO scoring_exam_seals(exam_id) VALUES($1) ON CONFLICT DO NOTHING',[examId]);
 await client.query('INSERT INTO publication_exports VALUES($1,$2)',[id,runId]);
 await client.query(`CREATE TEMP TABLE publication_ranked ON COMMIT DROP AS SELECT m.sheet_id,s.candidate_id,rank() OVER(ORDER BY m.normalised DESC,m.wrong ASC,d.date_of_birth ASC) AS merit_rank FROM sheet_marks m JOIN answer_sheets s ON s.id=m.sheet_id JOIN candidate_birth_dates d ON d.exam_id=s.exam_id AND d.candidate_id=s.candidate_id WHERE m.run_id=$1`,[runId]);
 await client.query('CREATE INDEX ON publication_ranked(candidate_id COLLATE "C")');
 const keyMap=new Map(keys.rows.map(k=>[k.id,k.questions]));const hashes:string[]=[];let after='';let total=0;
 for(;;){const batch=await client.query(`WITH page AS MATERIALIZED (SELECT * FROM publication_ranked WHERE candidate_id COLLATE "C">$2 ORDER BY candidate_id COLLATE "C" LIMIT 500) SELECT p.candidate_id,p.merit_rank,m.*,a.responses,s.checksum FROM page p JOIN sheet_marks m ON m.run_id=$1 AND m.sheet_id=p.sheet_id JOIN sheet_answers a ON a.sheet_id=p.sheet_id JOIN answer_sheets s ON s.id=p.sheet_id ORDER BY p.candidate_id COLLATE "C"`,[runId,after]);if(!batch.rowCount)break;
 const rows=batch.rows.map(r=>({candidateId:r.candidate_id,rawQuarters:r.raw_quarters,wrong:r.wrong,normalised:r.normalised,rank:Number(r.merit_rank),questionQuarters:score(r.responses,keyMap.get(r.key_id)).details.map(q=>q.quarters),sheetId:r.sheet_id,checksum:r.checksum,keyId:r.key_id,normalisationVersion:run.normalisation_version}));
 hashes.push(createHash('sha256').update(JSON.stringify(rows)).digest('hex'));const chunk=event('PublicationSnapshotChunk',id,{runId,index:hashes.length-1,rows},message.correlationId);chunk.causationId=message.eventId;await client.query('INSERT INTO outbox(id,body) VALUES($1,$2)',[chunk.eventId,chunk]);after=rows.at(-1)!.candidateId;total+=rows.length;
 }
 if(total!==run.expected_sheets)throw Error('Export row count mismatch');const manifest=event('PublicationSnapshotManifest',id,{runId,count:total,hashes},message.correlationId);manifest.causationId=message.eventId;await client.query('INSERT INTO outbox(id,body) VALUES($1,$2)',[manifest.eventId,manifest]);
}

