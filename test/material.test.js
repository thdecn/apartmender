import test from 'node:test';
import assert from 'node:assert/strict';
import {schedule, passageState, studentCalendar} from '../docs/login/practice/material-schedule.js';

test('missed days stay due, rests advance, day nine retires each passage independently', () => {
  const values = new Map();
  const storage = {getItem:k => values.get(k) ?? null, setItem:(k,v) => values.set(k,v)};
  const passage = passageState(storage,'slot',46);
  passage.setDirection('backward');
  assert.equal(passageState(storage,'slot',46).backward(),true);
  assert.deepEqual(passage.read(50), {day:1,visits:0});
  for (const [date, day] of [[51,1],[52,2],[56,3],[59,5],[61,7],[64,9]]) {
    assert.equal(passage.read(date).day,day);
    passage.complete(date);
    passage.complete(date);
    if (day === 9) break;
    assert.equal(passage.read(date).visits,2);
    if (day >= 3) {
      passage.complete(date+1);
      assert.deepEqual(passage.read(date+1),{day:day+1,rest:true});
    }
  }
  assert.deepEqual(passage.read(100),{day:9,complete:true});
  for (const args of [['new',46],['slot',50]]) {
    const other = passageState(storage,...args);
    assert.equal(other.backward(),false);
    assert.equal(other.read(100).day,1);
  }
  assert.throws(()=>schedule({day:4},100));
  const day = studentCalendar('Europe/Brussels');
  assert.equal(day(Date.parse('2026-03-29T22:00Z')) - day(Date.parse('2026-03-28T23:00Z')),1);
});

import {clearMaterial,materialStorage} from '../docs/login/practice/material-storage.js';

test('revocation removes only older generations in memory and on disk', () => {
  for (const available of [true,false]) {
    const disk = {
      setItem(k,v) {this[k]=v;}, getItem(k) {return this[k] ?? null;}, removeItem(k) {delete this[k];}
    };
    globalThis.window = {get localStorage(){ if (!available) throw Error(); return disk; }};
    try {
      const scoped = [materialStorage('a',1),materialStorage('a',2),materialStorage('b',1)];
      for (const store of scoped) store.setItem('direction','forward');
      clearMaterial('a',1);
      assert.deepEqual(scoped.map(s=>s.getItem('direction')),[null,'forward','forward']);
      clearMaterial('a',2);
      clearMaterial('b',1);
    } finally { delete globalThis.window; }
  }
});

test('a transient failed schedule read cannot overwrite a completed passage',()=>{
  let failed = false;
  const disk = {
    setItem(k,v) {this[k]=v;}, getItem(k) {if (failed) throw Error('retry'); return this[k] ?? null;},
    removeItem(k) {delete this[k];}
  };
  globalThis.window = {localStorage:disk};
  try {
    const store = materialStorage('student',1);
    const state = passageState(store,'instruction',46);
    store.setItem('instruction.46',JSON.stringify({day:9,date:50,visits:1}));
    failed = true;
    assert.throws(()=>state.complete(51),/retry/);
    failed = false;
    assert.equal(state.read(51).complete,true);
    clearMaterial('student',1);
  } finally { delete globalThis.window; }
});

test('a failed local write cannot roll back a later graduation in another tab',()=>{
  let full = true;
  const disk = {
    setItem(k,v) {if (full) throw Error('quota'); this[k]=v;}, getItem(k) {return this[k] ?? null;},
    removeItem(k) {delete this[k];}
  };
  globalThis.window = {localStorage:disk};
  try {
    const store = materialStorage('student',1);
    const state = passageState(store,'instruction',46);
    state.complete(1);
    assert.equal(state.read(2).day,2);
    full = false;
    disk.setItem('apartmender.material.v1.student.1.instruction.46',JSON.stringify({day:9,date:10,visits:1}));
    state.complete(11);
    assert.equal(state.read(11).complete,true);
    clearMaterial('student',1);
  } finally { delete globalThis.window; }
});
