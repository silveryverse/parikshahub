import pg from 'pg';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {drizzle} from 'drizzle-orm/node-postgres';
import {migrate as applyMigrations} from 'drizzle-orm/node-postgres/migrator';
import {readMigrationFiles} from 'drizzle-orm/migrator';
export const service=process.env.SERVICE_NAME??'applications';
if(!['applications','exams','scoring','publication'].includes(service))throw Error('Invalid service');
export const db=new pg.Pool({connectionString:process.env.DATABASE_URL??`postgres://pariksha:local@localhost:5432/${service}`});
export async function migrate(){
 const config={migrationsFolder:fileURLToPath(new URL('../migrations/',import.meta.url))};
 const files=readMigrationFiles(config),client=await db.connect();
 try{
  await client.query('SELECT pg_advisory_lock(735019)');
  await client.query('CREATE SCHEMA IF NOT EXISTS drizzle');
  await client.query('CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations(id serial PRIMARY KEY,hash text NOT NULL,created_at bigint)');
  const applied=await client.query('SELECT hash,created_at FROM drizzle.__drizzle_migrations ORDER BY created_at');
  for(const row of applied.rows){const file=files.find(f=>f.folderMillis===Number(row.created_at));if(!file||file.hash!==row.hash)throw Error('Applied migration differs from committed SQL; add a new migration instead of editing history');}
  if(!applied.rowCount&&(await client.query("SELECT to_regclass('public.schema_bootstrap_versions') AS table_name")).rows[0].table_name){
   // Adopt only byte-identical SQL already applied by the previous bootstrap.
   // No schema replay against the existing full-size fixture is necessary.
   await client.query('BEGIN');
   for(const file of files){const crlfHash=createHash('sha256').update(file.sql.join('--> statement-breakpoint').replace(/\r?\n/g,'\r\n')).digest('hex');const old=await client.query('SELECT 1 FROM schema_bootstrap_versions WHERE hash=ANY($1::text[])',[[file.hash,crlfHash]]);if(!old.rowCount)break;await client.query('INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES($1,$2)',[file.hash,file.folderMillis]);}
   await client.query('COMMIT');
  }
  await applyMigrations(drizzle(client),config);
 }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}
 finally{await client.query('SELECT pg_advisory_unlock(735019)').catch(()=>{});client.release();}
}
