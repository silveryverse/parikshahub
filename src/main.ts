import {auth} from './staff-auth.js';
import {candidateAuth} from './candidate-auth.js';
import {applications} from './applications.js';
import { publications } from './publication.js';
import express from 'express';
import { randomUUID } from 'node:crypto';
import { db,migrate,service } from './db.js';
import { broker } from './broker.js';
import { payments } from './payments.js';
import { migrateProfilePhotos } from './card-storage.js';
import { cards } from './cards.js';
import { allocations } from './allocation-jobs.js';
import { scoringSimulator } from './scoring-simulator.js';
import { scoring } from './scoring-jobs.js';
import { scans,ensureScanStorage } from './scans.js';
import { ZodError } from 'zod';
await migrate();
if(service==='exams')await migrateProfilePhotos();
if(service==='scoring')await ensureScanStorage();
const messaging=await broker();
const app=express(); app.use(express.json({limit:'1mb'}));
app.use((req,res,next)=>{res.setHeader('x-correlation-id',randomUUID());next();});
app.get('/health/live',(_req,res)=>res.json({service,status:'live'}));
app.get('/health/ready',async(_req,res)=>{try{await db.query('SELECT 1');res.json({service,status:'ready'});}catch{res.status(503).json({status:'unavailable'});}});
if(service==='exams'){app.use('/api',cards);app.use('/api',allocations);}
if(service==='scoring'){app.use('/api',scans);app.use('/api',scoring);app.use('/api',scoringSimulator);}
if(service==='publication')app.use('/api',publications);
if(service==='applications'){app.use('/api/auth/candidates',candidateAuth);app.use('/api/auth',auth);app.use('/api',applications);app.use('/api',payments);}
app.use((error:unknown,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{console.error(error);res.status(error instanceof ZodError?400:500).json({error:error instanceof ZodError?'Invalid request':'Internal error'});});
const server=app.listen(3000,()=>console.log(JSON.stringify({service,message:'listening',port:3000})));
async function stop(){server.close();await messaging.connection.close();await db.end();process.exit(0);}
process.on('SIGTERM',stop);process.on('SIGINT',stop);









