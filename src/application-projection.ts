import type {PoolClient} from 'pg';
import type {Event} from './contracts.js';
export async function projectApplication(client:PoolClient,message:Event){
 const p=message.payload as Record<string,any>;
 if(message.eventType==='ApplicationSubmitted'){
  await client.query('INSERT INTO eligible_applicants(exam_id,candidate_id,submitted) VALUES($1,$2,$3) ON CONFLICT(exam_id,candidate_id) DO UPDATE SET submitted=EXCLUDED.submitted',[p.examId,p.candidateId,p]);
  await client.query('INSERT INTO card_profiles(candidate_id,name,photo_key,version) VALUES($1,$2,$3,$4) ON CONFLICT(candidate_id) DO NOTHING',[p.candidateId,p.profile.name,p.profile.photo_key,p.profile.version]);
 }
 if(message.eventType==='FeeSettled')await client.query('INSERT INTO eligible_applicants(exam_id,candidate_id,paid,paid_at) VALUES($1,$2,true,$3) ON CONFLICT(exam_id,candidate_id) DO UPDATE SET paid=true,paid_at=LEAST(eligible_applicants.paid_at,EXCLUDED.paid_at)',[p.examId,p.candidateId,message.occurredAt]);
}
