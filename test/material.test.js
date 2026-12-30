import test from 'node:test';
import assert from 'node:assert/strict';
import {schedule, passageState, studentCalendar} from '../docs/login/practice/material-schedule.js';

test('missed days stay due, rests advance, day nine retires each passage independently', () => {
  const values = new Map();
  const storage = {getItem:k => values.get(k) ?? null, setItem:(k,v) => values.set(k,v),
    dates:k=>Array.from(values).filter(([name])=>name.startsWith(k+'.visit.')).map(([,value])=>Number(value))};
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

import {clearMaterial,materialStorage,retryMaterialWrites} from '../docs/login/practice/material-storage.js';

function withStorage(run) {
  const faults = {};
  const disk = {
    setItem(k,v) {if (faults.full) throw Error('quota'); this[k]=v;},
    getItem(k) {if (faults.read) throw Error('retry'); return this[k] ?? null;},
    removeItem(k) {delete this[k];}
  };
  globalThis.window = {get localStorage(){ if (faults.denied) throw Error(); return disk; }};
  try { run(materialStorage('student',1),disk,faults); }
  finally {
    faults.denied = false;
    clearMaterial('student',2);
    clearMaterial('other',1);
    delete globalThis.window;
  }
}

test('revocation removes only older generations in memory and on disk', () => {
  for (const denied of [true,false]) withStorage((store,disk,faults)=>{
    faults.denied = denied;
    const scoped = [store,materialStorage('student',2),materialStorage('other',1)];
    for (const s of scoped) s.setItem('direction','forward');
    clearMaterial('student',1);
    if (denied) assert.throws(()=>store.getItem('direction'), /unavailable/);
    faults.denied = false;
    retryMaterialWrites('student');
    assert.deepEqual(scoped.map(s=>s.getItem('direction')),[null,'forward','forward']);
  });
});

test('a transient failed schedule read cannot overwrite a completed passage',()=>withStorage((store,disk,faults)=>{
  const state = passageState(store,'instruction',46);
  store.setItem('instruction.46',JSON.stringify({day:9,date:50,visits:1}));
  faults.read = true;
  state.complete(51);
  assert.equal(retryMaterialWrites("student"),true);
  faults.read = false;
  assert.equal(state.read(51).complete,true);
  assert.equal(retryMaterialWrites('student'),false);
}));

test('a failed local write cannot roll back a later graduation in another tab',()=>withStorage((store,disk,faults)=>{
  const state = passageState(store,'instruction',46);
  faults.full = true;
  state.complete(1);
  assert.equal(state.read(2).day,2);
  faults.full = false;
  disk.setItem('apartmender.material.v1.student.1.instruction.46',JSON.stringify({day:9,date:10,visits:1}));
  state.complete(11);
  assert.equal(state.read(11).complete,true);
}));

test('quota recovery persists zone, direction and graduation when disk has not changed',()=>withStorage((store,disk,faults)=>{
  const key = 'apartmender.material.v1.student.1.';
  disk.setItem(key+'zone','UTC');
  const state = passageState(store,'instruction',46);
  for (const day of [1,2,3,5,7]) state.complete(day);
  faults.full = true;
  store.setItem('zone','Europe/Brussels');
  state.setDirection('backward');
  state.complete(9);
  assert.equal(store.getItem('zone'),'Europe/Brussels');
  assert.equal(retryMaterialWrites('student'),true);
  faults.full = false;
  assert.equal(retryMaterialWrites('student'),false);
  assert.equal(JSON.parse(disk.getItem(key+'zone')).value,'Europe/Brussels');
  assert.equal(JSON.parse(disk.getItem(key+'instruction.46.direction')).value,'backward');
  assert.equal(passageState(materialStorage('student',1),'instruction',46).read(9).complete,true);
}));

test('recovering denied storage preserves graduation and retries a missed completion',()=>withStorage((store,disk,faults)=>{
  disk.setItem('apartmender.material.v1.student.1.instruction.46',JSON.stringify({day:9,date:9,visits:1}));
  const done = passageState(store,'instruction',46);
  const due = passageState(store,'instruction',50);
  faults.denied = true;
  done.complete(11);
  faults.denied = false;
  faults.read = true;
  due.complete(11);
  faults.read = false;
  assert.equal(done.read(11).complete,true);
  assert.equal(due.read(11).visits,1);
}));

test('a peer cannot restore revoked writes after quota recovers',async ()=>{
  const {forgetMaterialMemory} = await import('../docs/login/practice/material-storage.js');
  withStorage((store,disk,faults)=>{
    faults.full = true;
    store.setItem('direction','forward');
    materialStorage('student',2).setItem('direction','backward');
    forgetMaterialMemory('student',1);
    faults.full = false;
    assert.equal(retryMaterialWrites('student'),false);
    assert.equal(store.getItem('direction'),null);
    assert.equal(materialStorage('student',2).getItem('direction'),'backward');
  });
});

test('out-of-order visits from two tabs replay once by date, including rest days',()=>withStorage((store,disk,faults)=>{
  const state = passageState(store,'instruction',46);
  faults.full = true;
  state.complete(3);
  const scope = 'apartmender.material.v1.student.1.instruction.46.visit.';
  for (const date of [1,2,4,5]) disk[scope+date] = String(date);
  assert.deepEqual(state.read(5),{day:5,visits:1});
  faults.full = false;
  for (let retry=0;retry<2;retry++) assert.equal(retryMaterialWrites('student'),false);
  assert.deepEqual(state.read(3),{day:3,visits:1});
  assert.deepEqual(state.read(4),{day:4,rest:true});
  assert.deepEqual(state.read(6),{day:6,rest:true});
}));

test('a revoked generation is purged after access to storage returns',()=>withStorage((store,disk,faults)=>{
  store.setItem('direction','forward');
  materialStorage('student',2).setItem('direction','backward');
  faults.denied = true;
  assert.equal(clearMaterial('student',1),false);
  faults.denied = false;
  retryMaterialWrites('student');
  assert.equal(store.getItem('direction'),null);
  assert.equal(materialStorage('student',2).getItem('direction'),'backward');
}));

test('older unsaved directions and timezone cannot supersede a later peer choice',()=>withStorage((store,disk,faults)=>{
  faults.full = true;
  store.setItem('instruction.46.direction','backward');
  store.setItem('zone','Europe/Brussels');
  faults.full = false;
  const at = performance.timeOrigin + performance.now() + 1;
  for (const [name,value] of [['instruction.46.direction','forward'],['zone','UTC']]) {
    disk.setItem('apartmender.material.v1.student.1.'+name,JSON.stringify({value,at}));
  }
  assert.equal(retryMaterialWrites('student'),false);
  assert.equal(store.getItem('instruction.46.direction'),'forward');
  assert.equal(store.getItem('zone'),'UTC');
}));

test('moving to an earlier Student date cannot reopen a retired passage',()=>withStorage(store=>{
  const passage = passageState(store,'instruction',46);
  const local = studentCalendar('Europe/Brussels');
  const west = studentCalendar('America/New_York');
  for (const day of [1,2,3,5,7,10]) passage.complete(local(Date.UTC(2027,0,day-1,23,15)));
  const instant = Date.UTC(2027,0,9,23,15);
  assert.equal(passage.read(local(instant)).complete,true);
  assert.equal(passage.read(west(instant)).complete,true);
}));
