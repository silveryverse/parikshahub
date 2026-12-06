import {CentreSetup} from './CentreSetup';
import {ScanUpload,AnswerKeyUpload} from './StaffUploads';
import {ExamSetup} from './ExamSetup';
import {CandidateSignIn,CandidateServices,type CandidateSession} from './Candidate';
import {useState,type FormEvent} from 'react';
import {createRoot} from 'react-dom/client';
import './style.css';
type Session=CandidateSession;
type Field={name:string;label:string;type?:string;hint?:string;value?:string};
type Operation={title:string;service:string;path:string;method?:string;fields:Field[];note?:string};
const id=(name:string,label:string):Field=>({name,label});
const operations:Record<string,Operation[]>={
 Fees:[
  {title:'Create or find fee',service:'applications',path:'/fees',method:'POST',fields:[id('candidateId','Candidate ID'),id('examId','Examination ID')],note:'Creates a ₹500 fee obligation, or returns the existing obligation for this candidate and examination.'},
  {title:'Check fee',service:'applications',path:'/fees/:id',fields:[id('id','Fee ID')]},
  {title:'Pay fee (local gateway simulator)',service:'applications',path:'/fees/:id/pay',method:'POST',fields:[id('id','Fee ID')],note:'This uses the local payment simulator. No real money is collected.'},
  {title:'Reconcile payment',service:'applications',path:'/fees/:id/reconcile',method:'POST',fields:[id('id','Fee ID')]}
 ],
 Allocation:[
  {title:'Start allocation',service:'exams',path:'/allocation/runs',method:'POST',fields:[id('snapshotId','Sealed snapshot ID')],note:'Uses an existing sealed snapshot. Reusing the same snapshot returns the same run.'},
  {title:'Check allocation run',service:'exams',path:'/allocation/runs/:id',fields:[id('id','Allocation run ID')]},
  {title:'View assignments',service:'exams',path:'/allocation/runs/:id/assignments',fields:[id('id','Allocation run ID')],note:'Shows the first page of up to 2,000 assignments.'}
 ],
 'Admit cards':[
  {title:'Check card generation',service:'exams',path:'/cards/status/:runId',fields:[id('runId','Allocation run ID')],note:'Checking status does not start workers. The large card run remains paused.'},
  {title:'View card failures',service:'exams',path:'/cards/failures/:runId',fields:[id('runId','Allocation run ID')]},
  {title:'Verify admit card',service:'exams',path:'/cards/verify/:id',fields:[id('id','Card ID')]}
 ],
 Scanning:[{title:'View sheets requiring review',service:'scoring',path:'/scans/review',fields:[],note:'Lists up to 100 sheets. Manual adjudication is not implemented yet.'},{title:'Check sheet upload',service:'scoring',path:'/scans/sheets/:id',fields:[id('id','Sheet ID')]}],
 Scoring:[
  {title:'Start scoring run',service:'scoring',path:'/scoring/runs',method:'POST',fields:[id('examId','Examination ID'),{name:'keyIds',label:'Answer key IDs',type:'list',hint:'Separate UUIDs with commas.'},{name:'expectedSheets',label:'Expected sheet count',type:'number'}],note:'The backend rejects incomplete cohorts or missing key coverage.'},
  {title:'Check scoring run',service:'scoring',path:'/scoring/runs/:id',fields:[id('id','Scoring run ID')]},
  {title:'View marks',service:'scoring',path:'/scoring/runs/:id/marks',fields:[id('id','Scoring run ID')],note:'Shows up to 1,000 marks.'}
 ],
 Publication:[
  {title:'Schedule result publication',service:'publication',path:'/publications',method:'POST',fields:[id('examId','Examination ID'),id('runId','Completed scoring run ID'),{name:'releaseAt',label:'Release time (UTC)',hint:'Use ISO format, for example 2026-12-07T10:00:00Z.'},id('reason','Publication reason')],note:'Release must be in the future. Results remain hidden until the database release gate opens.'},
  {title:'Check publication',service:'publication',path:'/publications/:id',fields:[id('id','Publication ID')]}
 ]
};
const menus:Record<string,string[]>={board:['Examination setup','Centre capacities','Allocation','Admit cards','Fees','Scanning','Scoring','Publication'],finance:['Fees'],scanner:['Scanning'],expert:['Scoring']};
async function request(service:string,path:string,token:string,method='GET',body?:unknown){
 const response=await fetch(`/${service}/api${path}`,{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:method==='GET'?undefined:JSON.stringify(body??{})});
 const text=await response.text();let data;try{data=JSON.parse(text);}catch{data={message:text||response.statusText};}
 if(!response.ok)throw Error(`${response.status}: ${data.error??data.message??data.status??response.statusText}`);
 return data;
}
function Value({value}:{value:unknown}){
 if(value===null||value===undefined)return <>—</>;
 if(typeof value!=='object')return <>{String(value)}</>;
 if(Array.isArray(value)){
  if(!value.length)return <p>No records found.</p>;
  if(value.every(v=>v!==null&&typeof v==='object'&&!Array.isArray(v))){const keys=Object.keys(value[0]);return <div className="table-scroll" tabIndex={0} role="region" aria-label="Records"><table><thead><tr>{keys.map(k=><th key={k}>{k.replaceAll('_',' ')}</th>)}</tr></thead><tbody>{value.map((row,i)=><tr key={i}>{keys.map(k=><td key={k}><Value value={row[k]}/></td>)}</tr>)}</tbody></table></div>;}
  return <span>{value.map(v=>typeof v==='object'?JSON.stringify(v):String(v)).join(', ')}</span>;
 }
 return <table className="details"><tbody>{Object.entries(value).map(([key,v])=><tr key={key}><th scope="row">{key==='amount'?'Amount (INR)':key.replaceAll('_',' ')}</th><td>{key==='amount'&&typeof v==='number'?new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(v/100):<Value value={v}/>}</td></tr>)}</tbody></table>;
}
function Task({operation,session}:{operation:Operation;session:Session}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[result,setResult]=useState<unknown>(undefined);
 async function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();const form=new FormData(event.currentTarget);let path=operation.path;const body:Record<string,unknown>={};
  for(const field of operation.fields){const raw=String(form.get(field.name)??'').trim();if(path.includes(':'+field.name))path=path.replace(':'+field.name,encodeURIComponent(raw));else body[field.name]=field.type==='number'?Number(raw):field.type==='list'?raw.split(',').map(x=>x.trim()).filter(Boolean):raw;}
  setBusy(true);setError('');setResult(undefined);try{setResult(await request(operation.service,path,session.token,operation.method,body));}catch(e){setError(e instanceof Error?e.message:'Request failed. Try again.');}finally{setBusy(false);}
 }
 return <section className="task"><h3>{operation.title}</h3>{operation.note&&<p>{operation.note}</p>}<form onSubmit={submit}>{operation.fields.map(field=><div className="field" key={field.name}><label htmlFor={operation.title+field.name}>{field.label}</label><input id={operation.title+field.name} name={field.name} type={field.type==='number'?'number':'text'} min={field.type==='number'?1:undefined} required aria-describedby={field.hint?operation.title+field.name+'-hint':undefined}/>{field.hint&&<small id={operation.title+field.name+'-hint'}>{field.hint}</small>}</div>)}<button disabled={busy}>{busy?'Please wait…':operation.title}</button></form>{error&&<p role="alert" className="error">{error}</p>}{result!==undefined&&<div className="response" role="status"><h4>Response</h4><Value value={result}/></div>}</section>;
}
function App(){
 const [session,setSession]=useState<Session|null>(null),[page,setPage]=useState('Home'),[error,setError]=useState(''),[busy,setBusy]=useState(false),[candidateMode,setCandidateMode]=useState(true);
 async function login(event:FormEvent<HTMLFormElement>){event.preventDefault();const data=new FormData(event.currentTarget);setBusy(true);setError('');try{const s=await request('applications','/auth/login','','POST',{username:data.get('username'),password:data.get('password')});setSession(s);setPage('Home');}catch(e){setError(e instanceof Error?e.message:'Sign-in failed.');}finally{setBusy(false);}}
 return <><a className="skip" href="#content">Skip to main content</a><header><h1>ParikshaHub</h1><p>Examination Administration Portal</p></header><nav aria-label="Main navigation"><a href="#home" aria-current={page==='Home'?'page':undefined} onClick={()=>setPage('Home')}>Home</a>{session&&session.role!=='candidate'&&menus[session.role].map(p=><a href={'#'+p.toLowerCase().replaceAll(' ','-')} key={p} aria-current={p===page?'page':undefined} onClick={()=>setPage(p)}>{p}</a>)}</nav><main id="content">{session?<><div className="account">Signed in: <strong>{session.username}</strong> ({session.role}) <button onClick={()=>{setSession(null);setPage('Home');}}>Sign out</button></div>{session.role==='candidate'?<CandidateServices session={session}/>:page==='Home'?<><h2>Staff services</h2><p>Select a service from the navigation above. Retain the IDs returned by each operation for status checks.</p><table><thead><tr><th>Service</th><th>Available work</th></tr></thead><tbody>{menus[session.role].map(p=><tr key={p}><td><a href={'#'+p.toLowerCase().replaceAll(' ','-')} onClick={()=>setPage(p)}>{p}</a></td><td>{p==='Examination setup'?'Create examination and application window':p==='Centre capacities'?'Save or import capacities and create allocation snapshots':operations[p].map(o=>o.title).join('; ')}</td></tr>)}</tbody></table><h3>Work in progress</h3><p>Department requisitions, manual scan adjudication and public deployment are still pending.</p><p>Large card generation is paused. This portal does not start card workers.</p></>:<>{page==='Examination setup'?<ExamSetup token={session.token}/>:page==='Centre capacities'?<CentreSetup token={session.token}/>:<><h2>{page}</h2>{page==='Scanning'&&<ScanUpload token={session.token}/>} {page==='Scoring'&&<AnswerKeyUpload token={session.token}/>} {operations[page].map(operation=><Task key={operation.title} operation={operation} session={session}/>)}</>}</>}</>:<><p><button onClick={()=>{setCandidateMode(!candidateMode);setError('');}}>{candidateMode?'Staff sign-in':'Candidate sign-in'}</button></p>{candidateMode?<CandidateSignIn onSignIn={s=>{setSession(s);setPage('Home');}}/>:<><h2>Staff sign-in</h2><p>Enter your assigned account details to access examination services.</p><form className="login" onSubmit={login}><div className="field"><label htmlFor="username">Username</label><input id="username" name="username" required autoComplete="username" maxLength={100}/></div><div className="field"><label htmlFor="password">Password</label><input id="password" name="password" type="password" required autoComplete="current-password" maxLength={200}/></div><button disabled={busy}>{busy?'Signing in…':'Sign in'}</button>{error&&<p role="alert" className="error">{error}</p>}</form><h3>Local assessment demo</h3><p>Demo usernames: board, finance, scanner, expert.<br/>Demo password: <code>Local-demo-2026!</code></p><p>Demo accounts must be explicitly enabled on the local backend. They are disabled in production.</p></>}</>}</main><footer>ParikshaHub · Local assessment environment</footer></>;
}
createRoot(document.getElementById('root')!).render(<App/>);
