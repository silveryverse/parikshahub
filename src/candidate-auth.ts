import {Router,type RequestHandler} from 'express';
import {randomBytes,randomUUID,scrypt as scryptCallback,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {z} from 'zod';
import {db} from './db.js';
import {readStaffToken,staffToken} from './staff-auth.js';
const scrypt=promisify(scryptCallback);
export const candidateAuth=Router();
const attempts=new Map<string,{count:number;until:number}>();
candidateAuth.use((req,res,next)=>{res.setHeader('Cache-Control','no-store');const now=Date.now();for(const [key,value] of attempts)if(value.until<=now)attempts.delete(key);const key=req.ip??'unknown';const entry=attempts.get(key)??{count:0,until:now+60000};if(entry.count>=20||attempts.size>10000){res.status(429).json({error:'Too many attempts. Try again in one minute.'});return;}entry.count++;attempts.set(key,entry);next();});
const credentials=z.object({username:z.string().trim().toLowerCase().min(3).max(80).regex(/^[a-z0-9][a-z0-9._-]+$/),password:z.string().min(12).max(128)});
candidateAuth.post('/register',async(req,res)=>{
 const input=credentials.extend({name:z.string().trim().min(1).max(100)}).parse(req.body);
 const id=randomUUID(),salt=randomBytes(16).toString('hex'),hash=(await scrypt(input.password,salt,64) as Buffer).toString('hex');
 const result=await db.query('INSERT INTO candidate_accounts(id,username,name,salt,password_hash) VALUES($1,$2,$3,$4,$5) ON CONFLICT(username) DO NOTHING RETURNING id,username,name',[id,input.username,input.name,salt,hash]);
 if(!result.rowCount){res.status(409).json({error:'Username unavailable. Choose another username.'});return;}
 res.status(201).json({token:staffToken(id,'candidate'),username:input.username,role:'candidate',candidateId:id,name:input.name,expiresInSeconds:3600});
});
candidateAuth.post('/login',async(req,res)=>{
 const input=credentials.parse(req.body);const result=await db.query('SELECT * FROM candidate_accounts WHERE username=$1',[input.username]);const account=result.rows[0];
 const supplied=await scrypt(input.password,account?.salt??'unknown-candidate',64) as Buffer;
 const expected=account?Buffer.from(account.password_hash,'hex'):Buffer.alloc(64);
 if(!account||expected.length!==supplied.length||!timingSafeEqual(expected,supplied)){res.status(401).json({error:'Incorrect username or password'});return;}
 res.json({token:staffToken(account.id,'candidate'),username:account.username,role:'candidate',candidateId:account.id,name:account.name,expiresInSeconds:3600});
});
export const candidateGuard:RequestHandler=(req,res,next)=>{const session=readStaffToken(String(req.headers.authorization??'').replace(/^Bearer /,''));if(!session){res.status(401).json({error:'Sign in again to continue'});return;}if(session.role!=='candidate'){res.status(403).json({error:'Candidate account required'});return;}res.locals.candidateId=session.username;res.setHeader('Cache-Control','private, no-store');next();};
