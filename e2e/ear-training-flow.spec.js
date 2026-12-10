import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { serveSite } from './site.js';
import { wav } from '../experiments/ear-training-audio/e2e/samples.mjs';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
let site, errors, privateCalls, samples;
const button = (page, name) => page.getByRole('button', { name, exact: true });
async function open(page, kind='transcription', origin='public') {
  await page.goto(`${site.origin}/flow-test?origin=${origin}`);
  await page.waitForFunction(()=>window.flow);
  await button(page,kind==='transcription'?'Melodic transcription':'Accidental correction').click();
  await expect(page.locator('.score-viewport > svg')).toBeVisible();
  await expect(page.locator('[data-score]')).toHaveAttribute('aria-busy','false');
}
test.beforeEach(async({page})=>{
  site=await serveSite();errors=[];privateCalls=[];samples=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{
    if(/supabase|\/auth\/|\/rest\/v1|\/login\//.test(r.url())||r.method()!=='GET')privateCalls.push(r.url());
    if(r.url().includes('raw.githubusercontent.com'))samples.push(r.url());
  });
  await page.addInitScript(()=>{
    localStorage.setItem('private-sentinel','unchanged');sessionStorage.setItem('private-sentinel','unchanged');
    window.reads=0;window.writes=0;window.starts=[];window.stops=0;window.resumes=0;window.closes=0;
    const get=Storage.prototype.getItem,set=Storage.prototype.setItem;
    Storage.prototype.getItem=function(...args){window.reads++;return get.apply(this,args)};
    Storage.prototype.setItem=function(...args){window.writes++;return set.apply(this,args)};
    const Audio=window.AudioContext??window.webkitAudioContext;
    const resume=Audio.prototype.resume,close=Audio.prototype.close,buffer=Audio.prototype.createBufferSource;
    Audio.prototype.resume=function(...args){window.resumes++;return resume.apply(this,args)};
    Audio.prototype.close=function(...args){window.closes++;return close.apply(this,args)};
    Audio.prototype.createBufferSource=function(...args){
      const source=buffer.apply(this,args),start=source.start,stop=source.stop;
      source.start=function(...args){window.starts.push({time:args[0],rate:source.playbackRate.value});return start.apply(this,args)};
      source.stop=function(...args){window.stops++;return stop.apply(this,args)};
      return source;
    };
  });
  const bundle=await readFile('tools/ear-training/.build/site/ear-training/flow.js');
  await page.route(`${site.origin}/ear-training/flow.js`,route=>route.fulfill({contentType:'text/javascript',body:bundle}));
  await page.route(`${site.origin}/flow-test**`,route=>route.fulfill({contentType:'text/html',body:`<!doctype html>
    <meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}</style>
    <link rel="stylesheet" href="/notation/score-renderer.css"><link rel="stylesheet" href="/ear-training/notation-editor.css">
    <link rel="stylesheet" href="/ear-training/exercise-flow.css"><main id="root"></main><script type="module">
    import {createEarTrainingFlow} from '/ear-training/flow.js';
    import {generateTranscription} from '/ear-training/transcription-generator.js';
    import {generateCorrection} from '/ear-training/correction-generator.js';
    import {submitAnswer} from '/ear-training/exercise-model.js';
    window.seedCalls=0;window.returned=[];
    window.authorTarget=kind=>kind==='transcription'?generateTranscription(lastSeed):generateCorrection(lastSeed);
    window.authorWrong=kind=>submitAnswer(authorTarget(kind)).wrongNoteIds;
    window.flow=createEarTrainingFlow({root:document.querySelector('#root'),origin:new URLSearchParams(location.search).get('origin'),
      nextSeed:()=>{seedCalls++;return window.lastSeed=Math.imul(seedCalls,0x9e3779b1)>>>0},
      onHome:origin=>{returned.push(origin);document.querySelector('#root').textContent='Returned Home'}});
    </script>`}));
  await page.route('https://raw.githubusercontent.com/smpldsnds/**',route=>route.fulfill({contentType:'audio/wav',body:wav(),headers:{'Access-Control-Allow-Origin':'*'}}));
});
test.afterEach(async({page})=>{
  try{
    expect(errors).toEqual([]);expect(privateCalls).toEqual([]);
    expect(await page.evaluate(()=>[reads,writes])).toEqual([0,0]);
    expect(await page.evaluate(()=>[localStorage.length,sessionStorage.length,localStorage.getItem('private-sentinel'),sessionStorage.getItem('private-sentinel')])).toEqual([1,1,'unchanged','unchanged']);
  }finally{await page.close();await site.close()}
});

test('chooser/edits are silent; replay is stable with cadence and Check plays only the answer',async({page})=>{
  await page.goto(`${site.origin}/flow-test?origin=public`);await page.waitForFunction(()=>window.flow);
  expect(await page.evaluate(()=>[seedCalls,resumes,starts.length])).toEqual([0,0,0]);expect(samples).toEqual([]);
  await button(page,'Melodic transcription').click();await expect(page.locator('.score-viewport > svg')).toBeVisible();
  await expect(page.locator('[data-chooser]')).toBeHidden();
  expect(await page.evaluate(()=>[seedCalls,resumes])).toEqual([1,0]);
  await button(page,'Replay original').click();await expect(page.locator('[data-audio]')).toHaveText('Playback started.');
  // smplr dispatches native voices through a lookahead queue, not all at play().
  await expect.poll(()=>page.evaluate(()=>starts.length),{timeout:10000}).toBe(17);const original=await page.evaluate(()=>starts.map(n=>n.rate));
  await button(page,'Check').click();await expect(page.locator('[data-feedback]')).toContainText('Check again: notes');
  await expect.poll(()=>page.evaluate(()=>starts.length)).toBe(25);
  const before=await page.evaluate(()=>starts.length);
  await button(page,'C').click();await expect(page.locator('[data-feedback]')).toHaveText('Not checked yet.');
  await expect(page.locator('[data-positions] [data-wrong]')).toHaveCount(0);
  expect(await page.evaluate(()=>starts.length)).toBe(before);
  await button(page,'Replay original').click();await expect.poll(()=>page.evaluate(()=>starts.length),{timeout:10000}).toBe(42);
  expect(await page.evaluate(()=>starts.slice(-17).map(n=>n.rate))).toEqual(original);
  expect(await page.evaluate(()=>seedCalls)).toBe(1);
});

test('both kinds can be solved, checked and revised repeatedly with wrong-only feedback',async({page})=>{
  await open(page);
  for(const kind of ['transcription','correction']){
    if(kind==='correction'){
      await button(page,'Choose exercise').click();await button(page,'Accidental correction').click();
      await expect(page.locator('[data-score]')).toHaveAttribute('aria-busy','false');
    }
    const target=await page.evaluate(kind=>authorTarget(kind).canonical,kind);
    const ids=kind==='transcription'?target.slice(1).map(n=>n.noteId):await page.evaluate(kind=>authorWrong(kind),kind);
    for(const id of ids){
      const index=target.findIndex(n=>n.noteId===id),note=target[index];await button(page,`Select note ${index+1}`).click();
      if(kind==='transcription'){
        await button(page,note.step).click();
        let octave=Number((await page.locator('[data-selection]').textContent()).match(/[A-G](\d)/)[1]);
        while(octave!==note.octave){await button(page,octave<note.octave?'Octave up':'Octave down').click();octave+=Math.sign(note.octave-octave)}
      }
      await button(page,['Flat ♭','Natural ♮','Sharp ♯'][note.alter+1]).click();
    }
    await button(page,'Check').click();await expect(page.locator('[data-feedback]')).toHaveText('All notes correct.');
    await button(page,'Select note 3').click();await button(page,target[2].alter===1?'Natural ♮':'Sharp ♯').click();
    await expect(page.locator('[data-feedback]')).toHaveText('Not checked yet.');
    await button(page,'Check').click();await expect(page.locator('[data-feedback]')).toContainText('Check again: notes');
    expect(await page.locator('[data-positions] [data-wrong]').count()).toBeGreaterThan(0);
  }
  expect(await page.evaluate(()=>seedCalls)).toBe(2);
});

test('revision during cold Check loading keeps its audio snapshot but never restores old feedback',async({page})=>{
  let release,entered;const gate=new Promise(r=>{release=r}),waiting=new Promise(r=>{entered=r});
  await page.route('https://raw.githubusercontent.com/smpldsnds/**',async route=>{entered();await gate;await route.fallback()});
  await open(page);await button(page,'Check').click();await waiting;
  await button(page,'F').click();await expect(page.locator('[data-feedback]')).toHaveText('Not checked yet.');
  release();await expect(page.locator('[data-audio]')).toHaveText('Playback started.');
  await expect.poll(()=>page.evaluate(()=>starts.length),{timeout:10000}).toBe(8);await expect(page.locator('[data-feedback]')).toHaveText('Not checked yet.');
  await expect(page.locator('[data-positions] [data-wrong]')).toHaveCount(0);
});

test('Stop/new source/background/Home fence pending audio and return both origins exactly once',async({page})=>{
  for(const origin of ['public','student']){
    let release,entered;const gate=new Promise(r=>{release=r}),waiting=new Promise(r=>{entered=r});
    await page.route('https://raw.githubusercontent.com/smpldsnds/**',async route=>{entered();await gate;await route.fallback()});
    await open(page,'correction',origin);await button(page,'Replay original').click();await waiting;
    await button(page,'Stop').click();await button(page,'New example').click();release();
    await expect(page.locator('[data-audio]')).toHaveText('Stopped.');
    await button(page,'Replay original').click();await expect(page.locator('[data-audio]')).toHaveText('Playback started.');
    await expect.poll(()=>page.evaluate(()=>starts.length),{timeout:10000}).toBe(17);
    await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await expect(page.locator('[data-audio]')).toHaveText('Stopped.');
    await button(page,'Home').click();await expect(page.locator('#root')).toHaveText('Returned Home');
    expect(await page.evaluate(()=>returned)).toEqual([origin]);expect(await page.evaluate(()=>closes)).toBe(1);
    await page.unroute('https://raw.githubusercontent.com/smpldsnds/**');
    await page.route('https://raw.githubusercontent.com/smpldsnds/**',route=>route.fulfill({contentType:'audio/wav',body:wav(),headers:{'Access-Control-Allow-Origin':'*'}}));
  }
});

test('tempo changes only schedule timing, preserves pitches and never generates a new example',async({page})=>{
  await open(page);await page.locator('[data-tempo]').fill('60');await page.locator('[data-tempo]').dispatchEvent('input');
  await button(page,'Replay original').click();await expect(page.locator('[data-audio]')).toHaveText('Playback started.');
  await expect.poll(()=>page.evaluate(()=>starts.length),{timeout:12000}).toBe(17);
  const slow=await page.evaluate(()=>starts.slice());
  await page.locator('[data-tempo]').fill('120');await page.locator('[data-tempo]').dispatchEvent('input');
  await expect(page.locator('[data-audio]')).toHaveText('Stopped.');
  await button(page,'Replay original').click();await expect.poll(()=>page.evaluate(()=>starts.length),{timeout:10000}).toBe(34);
  const fast=await page.evaluate(()=>starts.slice(-17));expect(fast.map(n=>n.rate)).toEqual(slow.map(n=>n.rate));
  expect(slow.at(-1).time-slow[0].time).toBeCloseTo(2*(fast.at(-1).time-fast[0].time),4);
  expect(await page.evaluate(()=>seedCalls)).toBe(1);
});

test('full flow fits accepted mobile layouts and retains large controls without exposing fixed pitches',async({page,browserName})=>{
  await open(page);await button(page,'Check').click();await expect(page.locator('[data-feedback]')).toContainText('Check again: notes');
  for(const [width,height]of[[320,740],[390,844],[844,390]]){
    await page.setViewportSize({width,height});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    const sizes=await page.locator('button:visible').evaluateAll(nodes=>nodes.map(n=>[n.getBoundingClientRect().width,n.getBoundingClientRect().height]));
    expect(sizes.every(([w,h])=>w>=44&&h>=44)).toBe(true);
    if(width===390)await page.screenshot({path:`/private/tmp/ear11-${browserName}-portrait.png`,fullPage:true});
  }
  expect(await page.locator('[data-feedback]').textContent()).not.toMatch(/[A-G][2-5]/);
  expect(await page.locator('button').allTextContents()).not.toContain('Play answer');
});
