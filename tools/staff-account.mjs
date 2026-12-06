import {randomBytes,scryptSync} from 'node:crypto';
const [username,role]=process.argv.slice(2);
if(!username||!['board','finance','scanner','expert'].includes(role)||!process.env.STAFF_PASSWORD){
 console.error('Set STAFF_PASSWORD, then run: node tools/staff-account.mjs <username> <board|finance|scanner|expert>');process.exit(1);
}
const salt=randomBytes(16).toString('hex');
console.log(JSON.stringify({username,role,salt,passwordHash:scryptSync(process.env.STAFF_PASSWORD,salt,64).toString('hex')}));
