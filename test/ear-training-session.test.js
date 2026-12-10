import test from 'node:test';
import assert from 'node:assert/strict';
import { createExerciseSession } from '../docs/ear-training/exercise-session.js';
import { originalEvents } from '../docs/ear-training/exercise-model.js';

function fixture() {
  const calls = [], states = []; let seeds = 0;
  const player = { stop: () => calls.push({ stop: true }), dispose: () => calls.push({ dispose: true }),
    play: (events, options) => { calls.push({ events, options }); return Promise.resolve(true); } };
  const session = createExerciseSession({ player, nextSeed: () => ++seeds * 2654435761 >>> 0, onChange: s => states.push(s) });
  return { session, calls, states, player, seeds: () => seeds };
}
const plays = fixture => fixture.calls.filter(c => c.events);

test('chooser is inert and unlimited original replay preserves canonical context with cadence in both kinds', async () => {
  const f = fixture(); assert.equal(f.seeds(), 0); assert.equal(await f.session.check(), false);
  for (const kind of ['transcription', 'correction']) {
    const state = f.session.newExercise(kind), before = f.seeds();
    const original = originalEvents(state.exercise);
    for (let i=0;i<5;i++) {
      assert.equal(await f.session.replayOriginal(), true);
      assert.deepEqual(plays(f).at(-1).events, original);
      assert.deepEqual(plays(f).at(-1).options.cadence, { key: state.exercise.key, clef: state.exercise.clef });
    }
    assert.equal(f.seeds(), before); assert.equal(f.session.snapshot().exercise, state.exercise);
  }
});

test('Check alone plays submitted answer, and edits before/after any checks are silent and unchecked', async () => {
  const f = fixture(); f.session.newExercise('transcription');
  f.session.edit('e1','letter','F'); assert.equal(plays(f).length,0);
  await f.session.check(); const submitted=f.session.snapshot().submission, played=plays(f).at(-1);
  assert.equal(played.options.cadence,undefined); assert.deepEqual(played.events,submitted.events);
  assert.equal(submitted.correct,false); assert.ok(submitted.wrongNoteIds.length);
  const original=originalEvents(f.session.snapshot().exercise);
  for(const letter of ['B','C','D']) {
    const count=plays(f).length; f.session.edit('e1','letter',letter);
    assert.equal(plays(f).length,count); assert.equal(f.session.snapshot().submission,null);
    assert.deepEqual(originalEvents(f.session.snapshot().exercise),original);
    await f.session.check(); assert.equal(plays(f).length,count+1);
  }
  assert.deepEqual(played.events,submitted.events); assert.ok(Object.isFrozen(submitted.events));
});

test('an edit during pending Check loading cannot cancel or mutate the submitted snapshot', async () => {
  const f=fixture();f.session.newExercise('transcription');
  let release; f.player.play=(events,options)=>{f.calls.push({events,options});return new Promise(r=>{release=r})};
  const pending=f.session.check(), submitted=f.session.snapshot().submission;
  const stops=f.calls.filter(c=>c.stop).length;
  f.session.edit('e1','letter',f.session.snapshot().exercise.answer[1].step==='C'?'D':'C');
  assert.equal(f.session.snapshot().submission,null);assert.equal(f.calls.filter(c=>c.stop).length,stops);
  assert.deepEqual(plays(f).at(-1).events,submitted.events);release(true);assert.equal(await pending,true);
  assert.equal(f.session.snapshot().submission,null);
});

test('correct/incorrect feedback follows sounding answers through unlimited real edits in both modes', async () => {
  for(const kind of ['transcription','correction']) {
    const f=fixture();const x=f.session.newExercise(kind).exercise;
    for(const note of x.canonical) {
      if(!x.editableNoteIds.includes(note.noteId))continue;
      if(kind==='transcription') {
        f.session.edit(note.noteId,'letter',note.step);
        while(f.session.snapshot().exercise.answer.find(n=>n.noteId===note.noteId).octave!==note.octave) {
          const current=f.session.snapshot().exercise.answer.find(n=>n.noteId===note.noteId).octave;
          f.session.edit(note.noteId,'octave',Math.sign(note.octave-current));
        }
      }
      f.session.edit(note.noteId,'accidental',note.alter);
    }
    assert.equal(plays(f).length,0);await f.session.check();assert.equal(f.session.snapshot().submission.correct,true);
    const note=x.canonical[2];f.session.edit(note.noteId,'accidental',note.alter===1?0:1);
    assert.equal(f.session.snapshot().submission,null);await f.session.check();assert.equal(f.session.snapshot().submission.correct,false);
    f.session.edit(note.noteId,'accidental',note.alter);await f.session.check();assert.equal(f.session.snapshot().submission.correct,true);
    assert.equal(f.seeds(),1);
  }
});

test('tempo, new source, chooser and disposal cancel owned audio without persistence or late actions', async () => {
  const f=fixture();const x=f.session.newExercise('correction').exercise;
  await f.session.replayOriginal();const original=plays(f).at(-1).events;
  f.session.setTempo(120);assert.equal(f.calls.at(-1).stop,true);await f.session.replayOriginal();
  assert.equal(plays(f).at(-1).options.bpm,120);assert.deepEqual(plays(f).at(-1).events,original);
  assert.equal(f.session.snapshot().exercise,x);
  for(const tempo of [NaN,59,161])assert.throws(()=>f.session.setTempo(tempo),TypeError);
  f.session.newExercise('transcription');assert.equal(f.seeds(),2);assert.equal(f.calls.at(-1).stop,true);
  f.session.chooseExercise();assert.equal(f.session.snapshot().exercise,null);assert.equal(f.calls.at(-1).stop,true);
  f.session.dispose();const count=f.calls.length;f.session.dispose();f.session.stop();f.session.newExercise('correction');
  assert.equal(await f.session.check(),false);assert.equal(await f.session.replayOriginal(),false);
  assert.equal(f.calls.length,count);assert.equal(f.session.snapshot().disposed,true);
});
