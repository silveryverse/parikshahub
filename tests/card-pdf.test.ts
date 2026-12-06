import test from 'node:test';
import assert from 'node:assert/strict';
import {PNG} from 'pngjs';
import {renderCard} from '../src/card-pdf.js';
test('one card version produces identical PDF bytes across retries',async()=>{const image=new PNG({width:2,height:2});image.data.fill(255);const input={id:'00000000-0000-4000-8000-000000000001',name:'Synthetic Candidate',candidateId:'candidate-a',centre:'Centre A',sitting:'Morning',photo:PNG.sync.write(image),verificationUrl:'http://localhost:3002/api/cards/verify/00000000-0000-4000-8000-000000000001',issuedAt:new Date('2026-12-05T10:00:00Z')};const first=await renderCard(input),retry=await renderCard(input);assert.deepEqual(retry,first);assert.equal(first.subarray(0,5).toString(),'%PDF-');});
