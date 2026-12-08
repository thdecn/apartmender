import test from 'node:test';
import assert from 'node:assert/strict';
import { cadenceEvents, planPlayback, createTransport } from '../docs/ear-training/playback.js';

const events = () => Array.from({ length: 8 }, (_, i) => ({ midi: 60 + i, beat: i / 2, beats: .5 }));
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
};
function fixture(readiness = [], resumes = []) {
  const states = [], sessions = [];
  const transport = createTransport({
    createContext() {
      const active = { notes: [], stops: 0, closed: 0, disposed: false, resumes: 0 };
      active.context = { currentTime: 10, state: 'running',
        resume: async () => { active.resumes++; await resumes.shift(); }, close: async () => { active.closed++; } };
      sessions.push(active);
      return active.context;
    },
    createPiano(context) {
      const active = sessions.find(s => s.context === context);
      return { ready: readiness[sessions.length - 1] ?? Promise.resolve(),
        start(note) { assert.equal(active.disposed, false); active.notes.push(note); },
        stop() { assert.equal(active.disposed, false); active.stops++; active.notes = []; },
        dispose() { assert.equal(active.disposed, false); active.disposed = true; active.notes = []; } };
    }, onState: state => states.push(state)
  });
  return { transport, states, sessions };
}

test('all key/clef cadences retain accepted major/minor tonic and dominant voicings', () => {
  for (const fifths of [-2, -1, 0, 1, 2]) for (const mode of ['major', 'minor']) for (const clef of ['treble', 'bass']) {
    const cadence = cadenceEvents({ fifths, mode }, clef);
    assert.equal(cadence.length, 9);
    assert.deepEqual(cadence.map(n => n.beat), [0, 0, 0, 1, 1, 1, 2, 2, 2]);
    assert.equal(cadence[1].midi - cadence[0].midi, mode === 'minor' ? 3 : 4);
    assert.equal(cadence[4].midi - cadence[3].midi, 4);
    assert.deepEqual(cadence.slice(0, 3).map(n => n.midi), cadence.slice(6).map(n => n.midi));
    assert.equal(cadence[0].midi % 12, (mode === 'minor' ? [7, 2, 9, 4, 11] : [10, 5, 0, 7, 2])[fifths + 2]);
  }
});

test('normalized rests/chords, cadence and tempo affect timing without changing pitch', () => {
  const input = [{ midi: 60, beat: 0, beats: .5 }, { midi: 64, beat: 0, beats: 1 }, { midi: 67, beat: 2, beats: .5 }];
  const slow = planPlayback(input, { bpm: 60 }), fast = planPlayback(input, { bpm: 120 });
  assert.deepEqual(slow.map(n => n.note), [60, 64, 67]);
  assert.deepEqual(fast.map(n => n.note), slow.map(n => n.note));
  assert.deepEqual(fast.map(n => n.offset), [0, 0, 1]);
  assert.deepEqual(slow.map(n => n.duration), [.5, 1, .5]);
  const original = planPlayback(events(), { bpm: 60, cadence: { key: { fifths: 0, mode: 'major' }, clef: 'treble' } });
  assert.equal(original.length, 17); assert.equal(original[9].offset, 3);
  assert.equal(planPlayback(events()).length, 8);
  input[0].midi = 72; assert.equal(slow[0].note, 60);
  assert.ok(Object.isFrozen(slow) && Object.isFrozen(slow[0]));
  assert.throws(() => planPlayback(events(), { bpm: NaN }));
  assert.throws(() => planPlayback([{ midi: 60, beat: -1, beats: 1 }]));
});

test('gesture resume is synchronous; scheduling awaits readiness and uses a copied snapshot', async () => {
  const load = deferred(), f = fixture([load.promise]), source = events();
  const playing = f.transport.play(source);
  assert.equal(f.sessions[0].resumes, 1);
  assert.deepEqual(f.sessions[0].notes, []);
  source[1].midi = 84; load.resolve();
  assert.equal(await playing, true);
  assert.equal(f.sessions[0].notes[1].note, 61);
  assert.equal(f.sessions[0].notes[0].time, 10.08);
  f.transport.dispose();
});

test('rapid replay while loading fences earlier work and reuses a single instrument', async () => {
  const load = deferred(), f = fixture([load.promise]);
  const first = f.transport.play(events());
  const newer = events(); newer[0].midi = 72;
  const second = f.transport.play(newer, { bpm: 120 });
  load.resolve(); assert.equal(await first, false); assert.equal(await second, true);
  assert.equal(f.sessions.length, 1); assert.equal(f.sessions[0].notes.length, 8);
  assert.equal(f.sessions[0].notes[0].note, 72);
  await f.transport.play(events());
  assert.equal(f.sessions.length, 1); assert.equal(f.sessions[0].notes.length, 8);
  f.transport.stop(); assert.deepEqual(f.sessions[0].notes, []);
});

test('Stop/source replacement and disposal while loading never start stale notes', async () => {
  for (const action of ['stop', 'dispose']) {
    const load = deferred(), f = fixture([load.promise]);
    const playing = f.transport.play(events()); f.transport[action](); load.resolve();
    assert.equal(await playing, false); assert.deepEqual(f.sessions[0].notes, []);
    f.transport.dispose(); f.transport.dispose(); f.transport.stop();
    assert.equal(await f.transport.play(events()), false);
    assert.equal(f.sessions[0].closed, 1);
  }
});

test('failed sample loading after Stop cleans up and the first retry gets a fresh session', async () => {
  const load = deferred(), f = fixture([load.promise]);
  const playing = f.transport.play(events()); f.transport.stop(); load.reject(Error('offline'));
  assert.equal(await playing, false); assert.equal(f.sessions[0].closed, 1);
  assert.equal(f.states.at(-1).phase, 'stopped');
  assert.equal(await f.transport.play(events()), true);
  assert.equal(f.sessions.length, 2); f.transport.dispose();
});

test('a superseded resume rejection cannot release the shared session after a newer play succeeds', async () => {
  const resume = deferred(), f = fixture([], [resume.promise, Promise.resolve()]);
  const stale = f.transport.play(events());
  assert.equal(await f.transport.play(events()), true);
  resume.reject(Error('superseded resume failed')); assert.equal(await stale, false);
  assert.equal(f.sessions[0].closed, 0); assert.equal(f.sessions[0].disposed, false);
  assert.equal(f.sessions[0].notes.length, 8);
  assert.equal(f.states.at(-1).phase, 'scheduled');
  f.transport.dispose();
});

test('suspended AudioContext reports error and releases owned resources', async () => {
  const load = deferred();
  const g = fixture([load.promise]), pending = g.transport.play(events());
  g.sessions[0].context.state = 'suspended'; load.resolve(); assert.equal(await pending, false);
  assert.equal(g.states.at(-1).phase, 'error'); assert.equal(g.sessions[0].closed, 1);
});

test('instrument construction failure closes its context and permits a retry', async () => {
  let closed = 0, attempts = 0;
  const transport = createTransport({
    createContext: () => ({ currentTime: 0, state: 'running', resume: async () => {}, close: async () => { closed++; } }),
    createPiano() {
      if (!attempts++) throw Error('instrument unavailable');
      return { ready: Promise.resolve(), start() {}, stop() {}, dispose() {} };
    }
  });
  assert.equal(await transport.play(events()), false); assert.equal(closed, 1);
  assert.equal(await transport.play(events()), true); transport.dispose(); assert.equal(closed, 2);
});
