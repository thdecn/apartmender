import test from 'node:test';
import assert from 'node:assert/strict';
import {createClick} from '../docs/login/practice/coordination/click.js';

test('click follows the chosen tempo and an interrupted or stopped context cannot keep sounding', async t => {
  const tones=[], stops=[], contexts=[];
  let tick;
  class Context {
    currentTime=0;
    state='suspended';
    constructor(){contexts.push(this);}
    async resume(){this.state='running';}
    async close(){this.state='closed';}
    createGain(){return {gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}};}
    createOscillator(){return {frequency:{},connect(gain){return gain;},start(at){tones.push(at);},stop(at){stops.push(at);}};}
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis,'AudioContext');
  Object.defineProperty(globalThis,'AudioContext',{value:Context,configurable:true});
  t.after(()=>previous ? Object.defineProperty(globalThis,'AudioContext',previous) : delete globalThis.AudioContext);
  t.mock.method(globalThis,'setInterval',fn=>{tick=fn;return 7;});
  t.mock.method(globalThis,'clearInterval',()=>{tick=null;});
  let interruptions=0;
  const click=createClick(()=>{interruptions++;click.stop();});
  assert.equal(await click.start(50),true);
  click.play(1220);
  const context=contexts[0];context.currentTime=1.15;tick();assert.deepEqual(tones,[0,1.2]);
  assert.equal(stops.at(-1),1.22);
  context.currentTime=2.35;tick();
  assert.deepEqual(tones,[0,1.2]);
  context.state='interrupted';context.onstatechange();
  assert.equal(context.state,'closed');assert.equal(tick,null);assert.equal(interruptions,1);
  assert.equal(await click.start(60),true);
  click.play(950);
  contexts[1].currentTime=0.95;tick();assert.deepEqual(tones,[0,1.2,0]);
  click.play(0);
  assert.equal(tick,null);
  assert.equal(contexts[1].state,'running');
  click.play(2000);
  contexts[1].currentTime=1.9;tick();
  assert.deepEqual(tones.slice(-2),[0.95,1.95]);
  click.stop();assert.equal(contexts[1].state,'closed');assert.equal(tick,null);
});
