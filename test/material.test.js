import test from 'node:test';
import assert from 'node:assert/strict';
import {schedule, passageState, calendarDay} from '../docs/login/practice/material-schedule.js';

test('missed days stay due, rests advance, day nine retires each passage independently', () => {
  const values = new Map();
  const storage = {getItem:k => values.get(k) ?? null, setItem:(k,v) => values.set(k,v)};
  const passage = passageState(storage,'student','slot',46);
  passage.setDirection('backward');
  assert.equal(passageState(storage,'student','slot',46).backward(),true);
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
  for (const args of [['other','slot',46],['student','new',46],['student','slot',50]]) {
    const other = passageState(storage,...args);
    assert.equal(other.backward(),false);
    assert.equal(other.read(100).day,1);
  }
  assert.throws(()=>schedule({day:4},100));
  assert.equal(calendarDay(new Date(2026,2,30))-calendarDay(new Date(2026,2,29)),1);
});
