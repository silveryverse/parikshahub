import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readStaffToken,staffToken,staffAllowed} from '../src/staff-auth.js';
test('staff sessions reject expiry, tampering and unknown roles',()=>{
 const token=staffToken('finance','finance');assert.equal(readStaffToken(token)?.username,'finance');
 assert.equal(readStaffToken(token+'x'),null);assert.equal(readStaffToken(staffToken('old','finance',Date.now()-1)),null);
 assert.equal(readStaffToken('invalid'),null);
});
test('staff roles enforce privileges independently of the portal menus',()=>{
 const finance=staffToken('finance','finance');assert.equal(staffAllowed(finance,'finance'),true);
 for(const role of ['board','scanner','expert'] as const)assert.equal(staffAllowed(finance,role),false);
 const board=staffToken('board','board');for(const role of ['board','scanner','expert','finance'] as const)assert.equal(staffAllowed(board,role),true);
});
test('candidate session is signed but grants no staff privileges',()=>{
 const token=staffToken('5e821e49-8271-42f8-918f-46155e6150c5','candidate');
 assert.equal(readStaffToken(token)?.role,'candidate');
 for(const role of ['board','finance','scanner','expert','candidate'] as const)assert.equal(staffAllowed(token,role),false);
});
