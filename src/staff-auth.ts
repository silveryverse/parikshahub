import {createHmac,randomBytes,scryptSync,timingSafeEqual} from 'node:crypto';
import {Router,type RequestHandler} from 'express';
import {z} from 'zod';

export const roles=['board','finance','scanner','expert','candidate'] as const;
export type Role=typeof roles[number];
const key=()=>process.env.SESSION_SECRET ?? (process.env.NODE_ENV==='production'?'': 'local-only-change-before-deployment');
const equal=(a:Buffer,b:Buffer)=>a.length===b.length&&timingSafeEqual(a,b);
export function staffToken(username:string,role:Role,expires=Date.now()+3600000){
 if(!key())throw new Error('SESSION_SECRET is required');
 const body=Buffer.from(JSON.stringify({username,role,expires,nonce:randomBytes(12).toString('hex')})).toString('base64url');
 return `${body}.${createHmac('sha256',key()).update(body).digest('base64url')}`;
}
export function readStaffToken(token:string):{username:string;role:Role;expires:number}|null{
 try{if(!key())return null;const [body,sig,...rest]=token.split('.');if(rest.length||!body||!sig)return null;
 if(!equal(createHmac('sha256',key()).update(body).digest(),Buffer.from(sig,'base64url')))return null;
 const parsed=z.object({username:z.string(),role:z.enum(roles),expires:z.number().finite()}).parse(JSON.parse(Buffer.from(body,'base64url').toString()));
 return parsed.expires>Date.now()?parsed:null;}catch{return null;}
}
export function staffAllowed(token:string,role:Role){const session=readStaffToken(token);return !!session&&session.role!=='candidate'&&(session.role==='board'||session.role===role);}
const requiredRole=(path:string):Role=>/^\/(fees|payments)(\/|$)/.test(path)?'finance':/^\/scans(\/|$)/.test(path)?'scanner':/^\/(keys|answers|scoring)(\/|$)/.test(path)?'expert':'board';
export const staffGuard:RequestHandler=(req,res,next)=>{
 const token=String(req.headers.authorization ?? '').replace(/^Bearer /,'');
 // The existing scenario runner uses this local-only operator credential.
 if(process.env.NODE_ENV!=='production'&&token===(process.env.DEMO_TOKEN ?? 'local-demo-token')){next();return;}
 const session=readStaffToken(token);if(!session){res.status(401).json({error:'Sign in again to continue'});return;}
 if(!staffAllowed(token,requiredRole(req.path))){res.status(403).json({error:'Your account cannot perform this operation'});return;}next();
};
export const auth=Router();
const accountSchema=z.array(z.object({username:z.string(),role:z.enum(roles),salt:z.string(),passwordHash:z.string()}));
const attempts=new Map<string,{count:number;until:number}>();
auth.post('/login',(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 const ip=req.ip??'unknown';const now=Date.now();for(const [id,v] of attempts)if(v.until<=now)attempts.delete(id);
 const attempt=attempts.get(ip)??{count:0,until:now+60000};if(attempt.count>=10||attempts.size>10000){res.status(429).json({error:'Too many sign-in attempts. Try again in one minute.'});return;}
 attempt.count++;attempts.set(ip,attempt);
 const input=z.object({username:z.string().min(1).max(100),password:z.string().min(1).max(200)}).parse(req.body);
 const accounts=process.env.STAFF_ACCOUNTS?accountSchema.parse(JSON.parse(process.env.STAFF_ACCOUNTS)):[];
 const configured=accounts.find(a=>a.username===input.username);
 const demo=process.env.NODE_ENV!=='production'&&process.env.ENABLE_DEMO_LOGIN==='true'&&['board','finance','scanner','expert'].includes(input.username);
 const salt=configured?.salt??'parikshahub-local-demo';
 const supplied=scryptSync(input.password,salt,64);
 const expected=configured?Buffer.from(configured.passwordHash,'hex'):scryptSync('Local-demo-2026!',salt,64);
 if(!(configured||demo)||!equal(supplied,expected)){res.status(401).json({error:'Incorrect username or password'});return;}
 attempts.delete(ip);const role=configured?.role??input.username as Role;
 res.json({token:staffToken(input.username,role),username:input.username,role,expiresInSeconds:3600});
});
