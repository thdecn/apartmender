import test from 'node:test';
import assert from 'node:assert/strict';
import { authorizeFingeringVisit } from '../docs/login/practice/fingering-visit.js';

const digest = 'a'.repeat(64);
const piece = {instructionId:crypto.randomUUID(), assignmentId:crypto.randomUUID(),
  hands:'left',firstBar:4,lastBar:6,notation:{editionId:'sha256:'+digest,version:'sha256:'+digest,descriptor:{sha256:digest}}};
const input = {piece,eventId:crypto.randomUUID(),generation:1,actor:crypto.randomUUID()};
const reply = {data:{...piece,editionId:piece.notation.editionId,contractVersion:1,
  outcome:'opened',visitToken:crypto.randomUUID(),credentialGeneration:1}};

for (const stall of ['request','identity']) {
  test('visit entry releases a stalled '+stall+' and discards late authority', async()=>{
    const gate = Promise.withResolvers();
    const closed = [];
    let signal;
    const result = await authorizeFingeringVisit(input, {
      request:(_,s)=>{signal=s;return stall==='request' ? gate.promise : reply;},
      identity:()=>stall==='identity' ? gate.promise : {outcome:'authenticated',userId:input.actor},
      close:token=>closed.push(token), timeoutMs:5,
    });
    assert.equal(result.outcome,'visit_unavailable');
    assert.equal(signal.aborted,true);
    gate.resolve(stall==='request' ? reply : {outcome:'authenticated',userId:input.actor});
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(closed,[reply.data.visitToken]);
  });
}
