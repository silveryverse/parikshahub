import {S3Client,CreateBucketCommand,PutObjectCommand} from '@aws-sdk/client-s3';
import {createHash} from 'node:crypto';
import {db} from './db.js';
export const cardStorage=new S3Client({region:'us-east-1',endpoint:process.env.S3_ENDPOINT ?? 'http://objectstore:8333',forcePathStyle:true,credentials:{accessKeyId:process.env.S3_ACCESS_KEY ?? 'pariksha',secretAccessKey:process.env.S3_SECRET_KEY ?? 'local-development-only'}});
export const cardFileStorage=new S3Client({region:'us-east-1',endpoint:process.env.S3_CARDS_ENDPOINT ?? process.env.S3_ENDPOINT ?? 'http://objectstore:8333',forcePathStyle:true,credentials:{accessKeyId:process.env.S3_ACCESS_KEY ?? 'pariksha',secretAccessKey:process.env.S3_SECRET_KEY ?? 'local-development-only'}});
export async function ensureCardBuckets(){for(const [storage,Bucket] of [[cardFileStorage,'admit-cards'],[cardStorage,'candidate-photos']] as const)try{await storage.send(new CreateBucketCommand({Bucket}));}catch(e){if(!['BucketAlreadyOwnedByYou','BucketAlreadyExists'].includes((e as Error).name))throw e;}}
export async function storePhoto(photo:Buffer){const key=`${createHash('sha256').update(photo).digest('hex')}.png`;await cardStorage.send(new PutObjectCommand({Bucket:'candidate-photos',Key:key,Body:photo,ContentType:'image/png'}));return key;}
export async function migrateProfilePhotos(){await ensureCardBuckets();for(;;){const rows=await db.query('SELECT candidate_id,photo,version FROM card_profiles WHERE photo IS NOT NULL LIMIT 100');if(!rows.rowCount)break;for(const row of rows.rows){const key=await storePhoto(row.photo);await db.query('UPDATE card_profiles SET photo_key=$1,photo=NULL WHERE candidate_id=$2 AND version=$3 AND photo=$4',[key,row.candidate_id,row.version,row.photo]);}}}

