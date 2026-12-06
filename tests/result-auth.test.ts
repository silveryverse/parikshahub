import test from 'node:test';
import assert from 'node:assert/strict';
import {resultToken,verifyResultToken} from '../src/result-auth.js';
test('candidate result access is signed and restricted to exam and candidate',()=>{const token=resultToken('exam-a','candidate-a');assert.ok(verifyResultToken(token,'exam-a','candidate-a'));assert.equal(verifyResultToken(token,'exam-b','candidate-a'),false);assert.equal(verifyResultToken(token,'exam-a','candidate-b'),false);assert.equal(verifyResultToken(token+'x','exam-a','candidate-a'),false);assert.equal(verifyResultToken('bad','exam-a','candidate-a'),false);});
