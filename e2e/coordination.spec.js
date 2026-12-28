import { test, expect } from '@playwright/test';
import { serveSite } from './site.js';

let site;
test.beforeAll(async () => { site = await serveSite(); });
test.afterAll(async () => { await site.close(); });

test('orange sheet resumes deliberately, retries unavailable audio and disposes with its owner', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.route('**/host-fixture',route=>route.fulfill({contentType:'text/html',body:'<main></main>'}));
  await page.goto(site.origin+'/host-fixture');
  await page.evaluate(async () => {
    const {openCoordinationSheet} = await import('/login/practice/coordination/sheet.js');
    const rows = new Map();
    const store = {
      async load({student}) { return rows.get(student) ?? {revision:0,progress:null}; },
      async save({student},progress,revision) {
        rows.set(student,{progress,revision:revision+1}); return revision+1;
      },
    };
    window.time = 0;
    window.enter = async student => {
      window.owner = new AbortController();
      await openCoordinationSheet(document.querySelector('main'),{
        student, store, signal:owner.signal, now:()=>window.time, random:()=>0.999,
        practiceDay:()=> '2026-12-28', onHome:result=>{window.finished=result;},
        clickFactory:onInterrupt=>{
          window.interruptAudio=onInterrupt;
          return {start:async bpm=>{window.clickedBPM=bpm;return window.audioAvailable;},
            stop:()=>{window.clickedBPM=null;}};
        },
      });
    };
    await window.enter('one');
  });
  const button = name => page.getByRole('button',{name,exact:true});
  await button('Faster').click();await button('Faster').click();await button('Ready').click();
  await expect(page.getByAltText('Score for bar 4')).toBeVisible();
  expect(await page.locator('img').evaluate(async img=>{await img.decode();return img.naturalWidth;})).toBeGreaterThan(0);
  await button('Metronome').click();await expect(page.getByRole('status')).toContainText('Audio unavailable');
  await page.evaluate(()=>{window.audioAvailable=true;window.time+=1000;});
  await button('Metronome').click();expect(await page.evaluate(()=>window.clickedBPM)).toBe(60);
  await page.evaluate(()=>{window.interruptAudio();window.time+=150000;});
  await expect(button('Resume')).toBeVisible();
  await expect(button('Correct')).toBeHidden();
  await button('Resume').click();await expect(page.getByText('119 s · 60 BPM')).toBeVisible();
  await button('Correct').click();await button('Home').click();
  expect(await page.evaluate(()=>window.finished.activeMs)).toBe(1000);
  await page.evaluate(()=>window.enter('one'));
  await expect(page.getByText('Quarter note = 60 BPM')).toBeVisible();await button('Ready').click();
  await expect(page.getByText(/1\/5 correct/)).toBeVisible();
  await page.evaluate(()=>window.owner.abort());await expect(page.locator('main')).toBeEmpty();
  await page.evaluate(()=>window.enter('two'));await expect(page.getByText('Quarter note = 50 BPM')).toBeVisible();
  await button('Ready').click();await expect(page.getByText(/0\/5 correct/)).toBeVisible();
});
