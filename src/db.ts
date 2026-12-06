import pg from 'pg';
import {readFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
export const service=process.env.SERVICE_NAME ?? 'applications';
if(!['applications','exams','scoring','publication'].includes(service))throw new Error('Invalid service');
export const db=new pg.Pool({connectionString:process.env.DATABASE_URL ?? `postgres://pariksha:local@localhost:5432/${service}`});
export async function migrate(){
 const directory=new URL('../migrations/',import.meta.url);
 for(const filename of (await readdir(directory)).filter(name=>/^\d+.*\.sql$/.test(name)).sort()){
 const source=await readFile(new URL(filename,directory),'utf8');const hash=createHash('sha256').update(source).digest('hex');const client=await db.connect();
 try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(735019)');await client.query('CREATE TABLE IF NOT EXISTS schema_bootstrap_versions(hash text PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now())');const applied=await client.query('SELECT 1 FROM schema_bootstrap_versions WHERE hash=$1',[hash]);if(!applied.rowCount){await client.query(source);await client.query('INSERT INTO schema_bootstrap_versions(hash) VALUES($1)',[hash]);}await client.query('COMMIT');}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
 }
}
