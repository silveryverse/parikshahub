// Tiny synthetic read-model fixture for account authorization tests; does not run the scoring/card pipeline.
import {execFileSync} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {S3Client,PutObjectCommand} from '@aws-sdk/client-s3';
import {PNG} from 'pngjs';
import {renderCard} from '../dist/card-pdf.js';
export function sql(database,statement){return execFileSync('docker',['compose','exec','-T','postgres','psql','-U','pariksha','-d',database,'-v','ON_ERROR_STOP=1','-At'],{input:statement,encoding:'utf8',stdio:['pipe','pipe','pipe']});}
export async function candidateFixture(candidateId){
 if(!/^[a-f0-9-]{36}$/.test(candidateId))throw Error('UUID candidate ID required');
 const snapshot=randomUUID(),run=randomUUID(),card=randomUUID(),publication=randomUUID(),exam='candidate-fixture-'+randomUUID();
 const photo=PNG.sync.write(new PNG({width:10,height:10,fill:true}));
 const pdf=await renderCard({id:card,candidateId,name:'Synthetic account fixture',centre:'Test centre',sitting:'1',photo,verificationUrl:`http://localhost:8080/exams/api/cards/verify/${card}`,issuedAt:new Date('2026-01-01T00:00:00Z')});
 const store=new S3Client({region:'us-east-1',endpoint:'http://localhost:8334',forcePathStyle:true,credentials:{accessKeyId:'pariksha',secretAccessKey:'local-development-only'}});const key=`candidate-fixture/${card}.pdf`;
 await store.send(new PutObjectCommand({Bucket:'admit-cards',Key:key,Body:pdf,ContentType:'application/pdf'}));store.destroy();
 sql('exams',`BEGIN;
 INSERT INTO allocation_snapshots(id,exam_id,input) VALUES('${snapshot}','${exam}','{}');
 INSERT INTO allocation_runs(id,snapshot_id,status) VALUES('${run}','${snapshot}','complete');
 INSERT INTO active_allocations(exam_id,run_id) VALUES('${exam}','${run}');
 INSERT INTO card_profiles(candidate_id,name,photo_key) VALUES('${candidateId}','Synthetic account fixture','fixture-only');
 INSERT INTO admit_cards(id,run_id,candidate_id,profile_version,status,object_key,centre,sitting) VALUES('${card}','${run}','${candidateId}',1,'ready','${key}','Test centre','1');COMMIT;`);
 const body=JSON.stringify({candidateId,rawQuarters:360,normalised:'91.25',rank:1,questionQuarters:Array(150).fill(0).map((_,i)=>i<90?4:0)});
 sql('publication',`BEGIN;INSERT INTO result_publications(id,exam_id,run_id,revision,reason,release_at,status) VALUES('${publication}','${exam}','${run}',1,'Synthetic account authorization fixture','9999-01-01','ready');INSERT INTO result_rows(publication_id,candidate_id,body) VALUES('${publication}','${candidateId}','${body}');COMMIT;`);
 return {exam,card,publication,pdfSha:createHash('sha256').update(pdf).digest('hex')};
}
