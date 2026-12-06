import {PNG} from 'pngjs';
const base=process.env.APPLICATIONS_URL??'http://localhost:3001';
const username='demo-candidate',password='Demo-candidate-2026!',examId='demo-recruitment-2026';
async function call(path,body,token,accepted=[200]){const response=await fetch(base+'/api'+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});const data=await response.json();if(!accepted.includes(response.status))throw Error(`${path}: ${response.status} ${JSON.stringify(data)}`);return {status:response.status,data};}
let ready=false;for(let i=0;i<120;i++){try{ready=(await fetch(base+'/health/ready',{signal:AbortSignal.timeout(3000)})).ok;}catch{}if(ready)break;await new Promise(r=>setTimeout(r,1000));}if(!ready)throw Error('Applications API not ready');
await call('/examinations',{id:examId,title:'Synthetic demonstration recruitment 2026',opensAt:'2026-01-01T00:00:00Z',closesAt:'2027-12-31T23:59:59Z',districts:['North','Central','South']},'local-demo-token',[201,409]);
await call('/auth/candidates/register',{username,password,name:'Demo Candidate'},undefined,[201,409]);
const {data:session}=await call('/auth/candidates/login',{username,password});const token=session.token;
let {data:existing}=await call('/candidate/applications',undefined,token);
let application=existing.applications.find(a=>a.exam_id===examId);
if(!application||application.status!=='submitted'){
 const photo=PNG.sync.write(new PNG({width:24,height:24,fill:true})).toString('base64');
 await call('/candidate/profile',{name:'Demo Candidate',dateOfBirth:'1998-01-15',photoBase64:photo},token);
 const {data:draft}=await call('/candidate/applications',{examId,preferences:['North','Central','South'],groundFloor:false,scribe:false},token);
 await call(`/candidate/applications/${draft.id}/submit`,{},token);
}
const {data:fees}=await call('/candidate/fees',undefined,token);const fee=fees.fees.find(f=>f.exam_id===examId);if(!fee)throw Error('Demo fee missing');
if(fee.status!=='paid'){
 const gateway=process.env.GATEWAY_URL??'http://localhost:3010';let gatewayReady=false;for(let i=0;i<60;i++){try{gatewayReady=(await fetch(gateway+'/health/ready',{signal:AbortSignal.timeout(3000)})).ok;}catch{}if(gatewayReady)break;await new Promise(r=>setTimeout(r,1000));}if(!gatewayReady)throw Error('Gateway not ready');
 await call(`/candidate/fees/${fee.id}/pay`,{},token);await call(`/candidate/fees/${fee.id}/reconcile`,{},token);
}
console.log(JSON.stringify({seeded:true,examId,candidateId:session.candidateId,username,password,application:'submitted',fee:'paid',staffUsers:['board','finance','scanner','expert'],staffPassword:'Local-demo-2026!',note:'Synthetic local-only data. Allocation and card generation are deliberately not started.'},null,2));
