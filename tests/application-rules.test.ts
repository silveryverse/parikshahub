import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PNG} from 'pngjs';
import {applicationInput,examInput,profileInput,validPhoto} from '../src/application-rules.js';
test('applications require distinct preferences and no caller-supplied identity',()=>{
 const input={examId:'exam',preferences:['A','B','C'],groundFloor:true,scribe:false};assert.equal(applicationInput.safeParse(input).success,true);
 assert.equal(applicationInput.safeParse({...input,preferences:['A','A','C']}).success,false);
 assert.equal(applicationInput.safeParse({...input,candidateId:'other'}).success,false);
});
test('exam windows and photo bytes are validated',()=>{
 const exam={id:'exam',title:'Test',opensAt:'2026-01-01T00:00:00Z',closesAt:'2027-01-01T00:00:00Z',districts:['A','B','C']};assert.equal(examInput.safeParse(exam).success,true);assert.equal(examInput.safeParse({...exam,closesAt:exam.opensAt}).success,false);
 assert.equal(profileInput.safeParse({name:'Name',dateOfBirth:'2999-01-01'}).success,false);
 const image=PNG.sync.write(new PNG({width:10,height:10}));assert.ok(validPhoto(image.toString('base64')));image[image.length-1]^=1;assert.equal(validPhoto(image.toString('base64')),null);assert.equal(validPhoto(Buffer.from('not an image').toString('base64')),null);
});
