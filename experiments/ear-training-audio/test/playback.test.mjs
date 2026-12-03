import test from 'node:test';
import assert from 'node:assert/strict';
import { example, plan, musicXML } from '../src/model.mjs';
import { createTransport } from '../src/transport.mjs';
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
function fixture(ready = Promise.resolve()) {
  const calls = [], states = [], instruments = [];
  const context = { currentTime: 10, state: 'running', resume: async () => { calls.push('resume'); }, close: async () => calls.push('close') };
  const transport = createTransport({ createContext: () => context, createPiano: () => {
    const piano = { ready: instruments.length ? Promise.resolve() : ready, disposed: false,
      start: note => { assert.equal(piano.disposed, false); calls.push(note); },
      stop: () => { assert.equal(piano.disposed, false); calls.push('stop'); }, dispose: () => { piano.disposed = true; calls.push('dispose'); } };
    instruments.push(piano); return piano;
  }, onState: state => states.push(state) });
  return { transport, calls, states, instruments };
}
test('bounded generated fixtures, cadence and tempo preserve pitches and exact eight-eighth rhythm', () => {
  for (const kind of ['transcription', 'correction']) for (const seed of [0, 1]) {
    const x = example(seed, kind); assert.equal(x.canonical.length, 8); assert.ok(Object.isFrozen(x.canonical));
    if (kind === 'correction') assert.equal(x.answer.filter((n, i) => n !== x.canonical[i]).length, 1);
    else assert.ok(x.answer.every(n => n === x.canonical[0]));
    const slow = plan(x.canonical, 60, true), fast = plan(x.canonical, 120, true);
    assert.equal(slow.length, 17); assert.deepEqual(slow.map(n => n.note), fast.map(n => n.note));
    assert.equal(slow[9].offset, 3); assert.equal(slow.at(-1).offset, 6.5); assert.equal(fast.at(-1).offset, 3.25);
    assert.equal(plan(x.answer, 96, false).length, 8); assert.match(musicXML(x.answer), /<score-partwise/);
  }
  assert.throws(() => plan(Array(8).fill(60), NaN, true));
});
test('resume starts synchronously, scheduling waits, snapshots survive later edits', async () => {
  const load = deferred(), f = fixture(load.promise), pitches = [...example().canonical];
  const play = f.transport.play(pitches, 96, false); assert.deepEqual(f.calls, ['resume']);
  pitches[1] = 72; load.resolve(); assert.equal(await play, true);
  const notes = f.calls.filter(x => typeof x === 'object'); assert.equal(notes.length, 8); assert.equal(notes[1].note, 64);
});
test('rapid replay schedules only the latest original; Stop while loading prevents late notes', async () => {
  const load = deferred(), f = fixture(load.promise);
  const a = f.transport.play(example().canonical, 60, true), b = f.transport.play(example(1).canonical, 120, true);
  load.resolve(); assert.equal(await a, false); assert.equal(await b, true);
  assert.equal(f.calls.filter(x => typeof x === 'object').length, 17);
  const pending = deferred(), g = fixture(pending.promise), c = g.transport.play(example().canonical, 96, true);
  g.transport.stop(); pending.resolve(); assert.equal(await c, false); assert.equal(g.calls.filter(x => typeof x === 'object').length, 0);
});
test('disposal is idempotent and later navigation stop cannot touch disposed instrument', async () => {
  const f = fixture(); await f.transport.play(example().canonical, 96, true);
  f.transport.dispose(); f.transport.dispose(); assert.doesNotThrow(() => f.transport.stop());
  assert.equal(await f.transport.play(example().canonical, 96, true), false);
});
test('sample failure after Stop permits a successful first retry', async () => {
  const load = deferred(), f = fixture(load.promise), first = f.transport.play(example().canonical, 96, true);
  f.transport.stop(); load.reject(Error('offline')); assert.equal(await first, false);
  assert.equal(await f.transport.play(example().canonical, 96, true), true);
});
