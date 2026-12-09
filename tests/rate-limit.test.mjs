import test from 'node:test';
import assert from 'node:assert/strict';
import { reserveGate } from '../rate-limit.mjs';
const HOUR=3600000;
const first={now:10000000, day:'2026-12-09',phoneHash:'aaa',id:'job1',gap:HOUR};
test('first attempt reserves both global interval and recipient day',()=>{
 const result=reserveGate(null,first);
 assert.equal(result.nextAllowedAt,first.now+HOUR);
 assert.equal(result.recipients.aaa,'job1');
});
test('different recipient is blocked during global cooldown',()=>{
 const current=reserveGate(null,first);
 assert.equal(reserveGate(current,{...first,now:first.now+100,phoneHash:'bbb',id:'job2'}),undefined);
});
test('same recipient stays blocked after cooldown on same India day',()=>{
 const current=reserveGate(null,first);
 assert.equal(reserveGate(current,{...first,now:first.now+HOUR+1,id:'job2'}),undefined);
});
test('different recipient is allowed after global cooldown',()=>{
 const current=reserveGate(null,first);
 const result=reserveGate(current,{...first,now:first.now+HOUR,phoneHash:'bbb',id:'job2'});
 assert.deepEqual(result.recipients,{aaa:'job1',bbb:'job2'});
});
test('new India day resets recipient eligibility, but not global cooldown',()=>{
 const current=reserveGate(null,first);
 assert.equal(reserveGate(current,{...first,now:first.now+1,day:'2026-12-10'}),undefined);
 const result=reserveGate(current,{...first,now:first.now+HOUR,day:'2026-12-10',id:'job2'});
 assert.deepEqual(result.recipients,{aaa:'job2'});
});
test('callback does not mutate the original Firebase state',()=>{
 const current=reserveGate(null,first);
 const snapshot=structuredClone(current);
 reserveGate(current,{...first,now:first.now+HOUR,phoneHash:'bbb',id:'job2'});
 assert.deepEqual(current,snapshot);
});
