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
