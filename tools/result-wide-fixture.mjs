import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
const count=Number(process.env.CANDIDATES ?? 900000);if(!Number.isInteger(count)||count<1||count>900000)throw Error('Invalid count');
const id=randomUUID(),examId='__load__-'+id;console.log('Seeding synthetic read-model-only fixture',count);
const query=`BEGIN; INSERT INTO result_publications(id,exam_id,run_id,revision,reason,release_at,status) VALUES('${id}','${examId}','${randomUUID()}',1,'SYNTHETIC LOAD FIXTURE: copied mark payloads, not a scored exam','2030-01-01T10:00:00Z','ready'); WITH template AS MATERIALIZED (SELECT body FROM result_rows LIMIT 1) INSERT INTO result_rows(publication_id,candidate_id,body) SELECT '${id}','load-'||lpad(i::text,7,'0'),jsonb_set(template.body,'{candidateId}',to_jsonb('load-'||lpad(i::text,7,'0'))) FROM template CROSS JOIN generate_series(1,${count}) i; COMMIT; SELECT count(*) FROM result_rows WHERE publication_id='${id}';`;
const output=execFileSync('docker',['compose','exec','-T','postgres','psql','-U','pariksha','-d','publication','-tA','-v','ON_ERROR_STOP=1'],{input:query,encoding:'utf8'});if(!output.trim().endsWith(String(count)))throw Error('Fixture count mismatch');
await mkdir('tmp',{recursive:true});await writeFile('tmp/publication-wide-fixture.json',JSON.stringify({examId,candidateId:'load-0000001',publicationId:id,candidateCount:count,dynamicTokens:true,fixtureOnly:true}));console.log('Ready:',id,'(read-model lookup benchmark only; no pipeline/merit claims)');
