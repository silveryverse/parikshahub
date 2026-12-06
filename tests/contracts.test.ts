import test from 'node:test';
import assert from 'node:assert/strict';
import {event,envelope,retryDelay} from '../src/contracts.js';
test('event envelope survives serialization and rejects incompatible versions',()=>{const value=event('FeeSettled','candidate-1',{amount:500});assert.deepEqual(envelope.parse(JSON.parse(JSON.stringify(value))),value);assert.equal(envelope.safeParse({...value,schemaVersion:2}).success,false);});
test('retry delay is bounded',()=>{assert.equal(retryDelay(0),1000);assert.equal(retryDelay(20),60000);});
