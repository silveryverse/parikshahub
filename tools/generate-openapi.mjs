import fs from 'node:fs';
const string=(extra={})=>({type:'string',...extra}),integer=(min=0)=>({type:'integer',minimum:min}),boolean={type:'boolean'};
const uuid=string({format:'uuid'}),date=string({format:'date'}),timestamp=string({format:'date-time'});
const array=(items,minItems=0,maxItems)=>({type:'array',items,minItems,...(maxItems?{maxItems}:{})});
const object=(properties,required=Object.keys(properties))=>({type:'object',properties,required});
const ref=name=>({$ref:'#/components/schemas/'+name});
const candidate=object({id:string(),appliedAt:{type:'number'},preferences:array(string(),3,3),groundFloor:boolean,scribe:boolean});
const capacity=object({id:string(),district:string(),centre:string(),sitting:string(),seats:integer(),groundFloor:integer(),scribes:integer()});
const sheet=object({examId:string(),sitting:string(),candidateId:string(),checksum:string({pattern:'^[a-f0-9]{64}$'}),bytes:{...integer(1),maximum:16777216},chunks:{...integer(1),maximum:64}});
const schemas={
 CentreBatch:object({capacities:array(capacity,1,10000)}),CentreSnapshot:object({examId:string()}),
 Examination:object({id:string(),title:string(),opensAt:timestamp,closesAt:timestamp,districts:array(string(),3,100)}),CandidateProfile:object({name:string({maxLength:100}),dateOfBirth:date,photoBase64:string({format:'byte',maxLength:400000})},['name','dateOfBirth']),CandidateApplication:object({examId:string(),preferences:array(string(),3,3),groundFloor:boolean,scribe:boolean}),EligibleSnapshot:object({examId:string(),capacities:array(capacity,1,10000)}),
 CandidateLogin:object({username:string({minLength:3,maxLength:80}),password:string({minLength:12,maxLength:128})}),CandidateRegister:object({username:string({minLength:3,maxLength:80}),password:string({minLength:12,maxLength:128}),name:string({minLength:1,maxLength:100})}),CandidateExam:object({examId:string({minLength:1,maxLength:100})}),
 Error:object({error:string()},[]),FeeInput:object({candidateId:string({maxLength:100}),examId:string({maxLength:100})}),PayInput:object({timeout:boolean},[]),
 Fee:object({id:uuid,candidate_id:string(),exam_id:string(),amount:{type:'integer',description:'Paise; standard fee is 50000'},status:string({enum:['pending','paid','waived']})}),
 PaymentCallback:object({obligationId:uuid,transactionId:uuid,amount:{type:'integer',enum:[50000]},status:string({enum:['success']})}),
 AllocationSnapshot:object({examId:string(),applicants:array(candidate,0,900000),capacities:array(capacity,0,10000)}),
 AllocationUpload:object({examId:string(),expectedApplicants:{...integer(1),maximum:900000},capacities:array(capacity,0,10000)}),ApplicantChunk:array(candidate,1,2000),AllocationRun:object({snapshotId:uuid}),
 CardProfile:object({name:string({minLength:1,maxLength:100,pattern:'^[ -~]+$'}),photoBase64:string({format:'byte',maxLength:400000,description:'PNG bytes encoded as base64'})}),
 ScanBatch:object({batchId:string({maxLength:100}),hubId:string({maxLength:100}),sheets:array(sheet,1,100)}),ScanChunk:object({dataBase64:string({format:'byte',maxLength:350000}),checksum:string({pattern:'^[a-f0-9]{64}$'})}),
 Key:object({examId:string(),sitting:string(),questions:array(object({accepted:array(string({enum:['A','B','C','D']}),0,4),dropped:boolean}),150,150),final:boolean,reason:string({minLength:1})}),
 CandidateDates:object({examId:string(),candidates:array(object({candidateId:string(),dateOfBirth:date}),1,2000)}),ScoringRun:object({examId:string(),keyIds:array(uuid,1),expectedSheets:integer(1)}),
 Publication:object({examId:string(),runId:uuid,releaseAt:timestamp,reason:string({minLength:1})}),ResultAccess:object({examId:string(),candidateId:string()}),Clock:object({now:{...timestamp,nullable:true}}),
 SimulatorCohort:object({examId:string(),count:{...integer(9),maximum:300000}}),GatewayCharge:object({id:uuid,amount:{type:'integer',enum:[50000]},timeout:boolean},['id','amount']),GatewayCallback:object({id:uuid,delaySeconds:{...integer(),maximum:86400}}),GatewayAdvance:object({seconds:{...integer(),maximum:86400}})
};
const body={
 '/api/allocation/centres/{examId}':'CentreBatch','/api/allocation/centre-snapshots':'CentreSnapshot',
 '/api/examinations':'Examination','/api/candidate/profile':'CandidateProfile','/api/candidate/applications':'CandidateApplication','/api/allocation/eligible-snapshots':'EligibleSnapshot',
 '/api/auth/candidates/register':'CandidateRegister','/api/auth/candidates/login':'CandidateLogin','/api/candidate/fees':'CandidateExam','/api/candidate/result-access':'CandidateExam',
 '/api/fees':'FeeInput','/api/fees/{id}/pay':'PayInput','/api/payments/callback':'PaymentCallback',
 '/api/allocation/snapshots':'AllocationSnapshot','/api/allocation/uploads':'AllocationUpload','/api/allocation/uploads/{id}/chunks/{index}':'ApplicantChunk','/api/allocation/runs':'AllocationRun',
 '/api/cards/profiles/{candidateId}':'CardProfile','/api/scans/batches':'ScanBatch','/api/scans/sheets/{id}/chunks/{index}':'ScanChunk',
 '/api/keys':'Key','/api/scoring/candidates':'CandidateDates','/api/scoring/runs':'ScoringRun','/api/simulator/scoring-cohort':'SimulatorCohort',
 '/api/publications':'Publication','/api/result-access':'ResultAccess','/api/publication-clock':'Clock',
 '/charges':'GatewayCharge','/callbacks':'GatewayCallback','/clock/advance':'GatewayAdvance'
};
const descriptions={
 '/api/fees':'Create or return the one fee obligation per candidate/exam. Amounts are in paise.',
 '/api/payments/callback':'HMAC-SHA256 in x-signature over compact JSON.stringify(parsed request). Valid success callbacks settle once; unsigned requests fail.',
 '/api/allocation/uploads':'Create a chunked upload; no run can start until it is sealed.',
 '/api/allocation/uploads/{id}/chunks/{index}':'Indexed chunk retries accept identical content and reject conflicts.',
 '/api/cards/verify/{id}':'Public validity only; returns no personal details.',
 '/api/cards/{id}/download':'Only current ready cards download. Replaced/queued cards return 409.',
 '/api/scans/sheets/{id}/complete':'Verifies chunk/full checksums. Corrupt PNGs are retained as review_corrupt; extraction is a separate worker step.',
 '/api/keys':'Immutable numbered key. Multiple accepted answers allowed; non-dropped questions need an accepted answer. Sealed exams reject new keys.',
 '/api/scoring/runs':'Freezes cohort/key references. Missing extraction/key coverage or count mismatch returns 409; zero-variance normalisation fails explicitly.',
 '/api/publications':'Allocate a revision attempt and request source export via events. Must prepare before future release time.',
 '/api/results/{examId}/{candidateId}':'Candidate-scoped token required. Results remain hidden until ready and released. Every lookup checks the database gate even for cached bodies.',
 '/api/result-access':'Development operator issues a one-hour exam/candidate-scoped HMAC token. This is not production candidate login.',
 '/api/publication-clock':'Local test control only when ENABLE_PUBLICATION_CLOCK=true; null restores real time.',
 '/api/simulator/scoring-cohort':'Development-only bulk fixture when ENABLE_SCORING_SIMULATOR=true. Bypasses upload path; no ingestion-throughput claim.'
};
const sources=[['applications.ts',3001,'Applications'],['candidate-auth.ts',3001,'Candidate accounts'],['payments.ts',3001,'Payments'],['allocation-jobs.ts',3002,'Allocation'],['cards.ts',3002,'Cards'],['scans.ts',3003,'Scans'],['scoring-jobs.ts',3003,'Scoring'],['scoring-simulator.ts',3003,'Simulators'],['publication.ts',3004,'Publication'],['gateway.ts',3010,'Gateway']];
const paths={};let count=0;
for(const [file,port,tag] of sources){const source=fs.readFileSync('src/'+file,'utf8');for(const match of source.matchAll(/\.(get|post|put)\('([^']+)'/g)){
 const method=match[1],path=(port===3010?'':file==='candidate-auth.ts'?'/api/auth/candidates':'/api')+match[2].replace(/:([A-Za-z]+)/g,'{$1}');
 const success=method==='post'&&['/api/allocation/centre-snapshots','/api/examinations','/api/allocation/eligible-snapshots','/api/candidate/fees','/api/auth/candidates/register','/api/fees','/api/allocation/snapshots','/api/allocation/uploads','/api/scans/batches','/api/keys','/api/simulator/scoring-cohort'].includes(path)?'201':method==='post'&&['/api/allocation/runs','/api/scoring/runs','/api/publications','/api/cards/runs/{runId}'].includes(path)?'202':'200';
 const operation={tags:[tag],summary:method.toUpperCase()+' '+path,description:descriptions[path] ?? 'Development interface; see source and README for lifecycle constraints.',operationId:tag.toLowerCase()+method+path.replace(/[^a-zA-Z0-9]/g,''),security:[{[port===3010?'GatewayBearer':'OperatorBearer']:[]}],responses:{[success]:{description:'Success',content:{'application/json':{schema:{type:'object',additionalProperties:true,description:'Response fields mirror the documented service state; additive fields are allowed.'}}}},'400':{description:'Invalid request'},'401':{description:'Invalid/missing credentials'},'403':{description:'Role does not permit this operation'},'404':{description:'Not found or not released'},'409':{description:'Conflict, incomplete or invalid state'},'500':{description:'Unexpected server error'}}};
 const parameters=[...path.matchAll(/\{([^}]+)\}/g)].map(m=>({name:m[1],in:'path',required:true,schema:m[1]==='index'?integer():['id','runId'].includes(m[1])?uuid:string()}));
 if(path.endsWith('/assignments'))parameters.push({name:'after',in:'query',required:false,schema:string(),description:'Exclusive candidate-ID cursor; maximum 2000 rows'});
 if(parameters.length)operation.parameters=parameters;
 if(body[path]&&method!=='get')operation.requestBody={required:true,content:{'application/json':{schema:ref(body[path])}}};
 if(path==='/api/payments/callback'){operation.security=[];operation.parameters=[{name:'x-signature',in:'header',required:true,schema:string({pattern:'^[a-f0-9]{64}$'})}];}
 if(path==='/api/examinations'&&method==='get')operation.security=[];
 if(path.endsWith('/profile/photo'))operation.responses[success]={description:'Owned PNG photograph',content:{'image/png':{schema:{type:'string',format:'binary'}}}};
 if(path==='/api/cards/verify/{id}'||path==='/health/ready'||path.startsWith('/api/auth/candidates/'))operation.security=[];
 if(path.startsWith('/api/candidate/')){operation.security=[{CandidateSession:[]}];operation.description='Candidate session required. Record ownership is derived from the signed session; callers cannot choose another candidate ID.';}
 if(path==='/api/results/{examId}/{candidateId}')operation.security=[{CandidateBearer:[]}];
 if(path.endsWith('/download'))operation.responses[success]={description:'Current admit-card PDF',content:{'application/pdf':{schema:{type:'string',format:'binary'}}}};
 if(path==='/api/fees'&&method==='post')operation.responses[success].content['application/json'].schema=ref('Fee');
 if(path==='/api/fees/{id}'&&method==='get')operation.responses[success].content['application/json'].schema=ref('Fee');
 if(path.includes('/pay')||path==='/charges')operation.responses['504']={description:'Provider timeout; charge may have succeeded. Reconcile/retry the same obligation.'};
 paths[path] ??={servers:[{url:'http://localhost:'+port}]};paths[path][method]=operation;count++;
}}
paths['/api/auth/login']={servers:[{url:'http://localhost:3001'}],post:{summary:'Staff sign-in',security:[],description:'Returns a one-hour signed staff session. Roles are board, finance, scanner and expert. Local demo accounts require ENABLE_DEMO_LOGIN=true and are disabled in production.',requestBody:{required:true,content:{'application/json':{schema:object({username:string({maxLength:100}),password:string({maxLength:200})})}}},responses:{'200':{description:'Signed session',content:{'application/json':{schema:object({token:string(),username:string(),role:string({enum:['board','finance','scanner','expert']}),expiresInSeconds:integer(1)})}}},'401':{description:'Incorrect credentials'},'429':{description:'Too many attempts; retry after one minute'}}}};
for(const path of ['/health/live','/health/ready'])paths[path]={get:{summary:path,security:[],responses:{'200':{description:'Healthy'},'503':{description:'Unavailable'}}}};
const spec={openapi:'3.0.3',info:{title:'ParikshaHub development APIs',version:'0.1.0',description:'Implemented interfaces only. Operator tokens and simulator controls are development facilities. Candidate accounts are supported; examination applications are supported; departments, refunds and notifications remain pending.'},servers:[3001,3002,3003,3004].map(p=>({url:'http://localhost:'+p})),paths,components:{securitySchemes:{CandidateSession:{type:'http',scheme:'bearer',description:'One-hour candidate account session from /api/auth/candidates/register or /login. Distinct from result-scope tokens.'},OperatorBearer:{type:'http',scheme:'bearer',description:'Signed staff token from /api/auth/login, with server-enforced role access. Legacy local-demo-token is development-only.'},GatewayBearer:{type:'http',scheme:'bearer',description:'local-gateway-secret in local setup'},CandidateBearer:{type:'http',scheme:'bearer',description:'Signed token from /api/result-access; restricted to one exam/candidate, one-hour expiry'}},schemas}};
function yaml(value,indent=0){const pad=' '.repeat(indent);if(Array.isArray(value)){if(!value.length)return pad+'[]\n';return value.map(v=>typeof v==='object'&&v!==null?pad+'-\n'+yaml(v,indent+2):pad+'- '+JSON.stringify(v)+'\n').join('');}return Object.entries(value).map(([key,v])=>{if(v===undefined)return '';const head=pad+JSON.stringify(key)+':';if(v&&typeof v==='object'&&Object.keys(v).length)return head+'\n'+yaml(v,indent+2);return head+' '+JSON.stringify(v)+'\n';}).join('');}
fs.mkdirSync('tmp',{recursive:true});fs.mkdirSync('docs',{recursive:true});fs.writeFileSync('docs/openapi.yaml',yaml(spec));fs.writeFileSync('tmp/openapi.json',JSON.stringify(spec));console.log('Generated OpenAPI for',count,'implemented operations plus health endpoints');


