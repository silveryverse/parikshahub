import {createHash} from 'node:crypto';
import {createClient} from 'redis';
import {db} from './db.js';
type Body=Record<string,any>;
type Entry={body:Body;expires:number};
const local=new Map<string,Entry>();
const pending=new Map<string,Promise<Body|null>>();
const metrics={memoryHits:0,redisHits:0,databaseReads:0,coalesced:0,redisErrors:0};
let client:ReturnType<typeof createClient>|undefined;
let connecting:Promise<ReturnType<typeof createClient>|null>|undefined;
let retryAt=0;
async function redis(){
 if(client?.isReady)return client;
 if(Date.now()<retryAt)return null;
 if(connecting)return connecting;
 connecting=(async()=>{const next=createClient({url:process.env.REDIS_URL ?? 'redis://redis:6379',socket:{connectTimeout:300,reconnectStrategy:false},disableOfflineQueue:true});next.on('error',()=>{metrics.redisErrors++;});try{await next.connect();client=next;return next;}catch{retryAt=Date.now()+5000;return null;}finally{connecting=undefined;}})();return connecting;
}
function remember(key:string,body:Body){local.delete(key);local.set(key,{body,expires:Date.now()+300000});while(local.size>5000)local.delete(local.keys().next().value!);}
export function cacheStatus(){return {...metrics,entries:local.size,inFlight:pending.size};}
export function clearLocalResultCache(){local.clear();}
export async function resultBody(publicationId:string,candidateId:string):Promise<Body|null>{
 const key=`result:v1:${publicationId}:${createHash('sha256').update(candidateId).digest('hex')}`;
 const found=local.get(key);if(found&&found.expires>Date.now()){metrics.memoryHits++;local.delete(key);local.set(key,found);return found.body;}local.delete(key);
 const existing=pending.get(key);if(existing){metrics.coalesced++;return existing;}
 const work=(async()=>{const shared=await redis();
 if(shared)try{const value=await shared.get(key);if(value){const body=JSON.parse(value);if(body.candidateId===candidateId){metrics.redisHits++;remember(key,body);return body;}}}catch{metrics.redisErrors++;}
 metrics.databaseReads++;const rows=await db.query('SELECT body FROM result_rows WHERE publication_id=$1 AND candidate_id=$2',[publicationId,candidateId]);if(!rows.rowCount)return null;
 const body=rows.rows[0].body;remember(key,body);if(shared)try{await shared.set(key,JSON.stringify(body),{EX:300});}catch{metrics.redisErrors++;}return body;
 })();pending.set(key,work);try{return await work;}finally{pending.delete(key);}
}
