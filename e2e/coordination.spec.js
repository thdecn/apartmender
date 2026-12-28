import { test, expect } from '@playwright/test';
import { serveSite } from './site.js';

let site;
test.beforeAll(async () => { site = await serveSite(); });
test.afterAll(async () => { await site.close(); });

test.beforeEach(async ({page}) => {
  await page.route('**/e2e/coordination-store.js',route=>route.fulfill({path:'e2e/coordination-store.js'}));
  await page.route('**/docs/login/practice/coordination/progress.js',route=>route.fulfill({path:'docs/login/practice/coordination/progress.js'}));
  await page.setViewportSize({width:390,height:844});
  await page.route('**/host-fixture',route=>route.fulfill({contentType:'text/html',body:'<main></main>'}));
  await page.goto(site.origin+'/host-fixture');
  await page.evaluate(async () => {
    const {openCoordinationSheet} = await import('/login/practice/coordination/sheet.js');
    const {memoryStore} = await import('/e2e/coordination-store.js');
    const store = window.store = memoryStore();
    window.time = 0;
    window.enter = async student => {
      window.owner = new AbortController();
      await openCoordinationSheet(document.querySelector('main'),{
        student, store, signal:owner.signal, now:()=>window.time, random:()=>0.999,
        onHome:result=>{window.finished=result;},
        clickFactory:onInterrupt=>{
          window.interruptAudio=onInterrupt;
          return {start:async bpm=>{window.clickedBPM=bpm;return window.audioAvailable;},
            stop:()=>{window.clickedBPM=null;}};
        },
      });
    };
    await window.enter('one');
  });
});

test('orange sheet resumes deliberately, retries unavailable audio and disposes with its owner', async ({page}) => {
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

test('a failed save silences audio, preserves active time and keeps Home available',async({page})=>{
  const button = name => page.getByRole('button',{name,exact:true});
  await button('Ready').click();
  await page.evaluate(()=>{
    window.audioAvailable=true;
    window.time=3000;
    window.store.apply=async()=>{throw new Error('offline');};
  });
  await button('Metronome').click();
  await button('Correct').click();
  await expect(button('Retry save')).toBeEnabled();
  expect(await page.evaluate(()=>window.clickedBPM)).toBeNull();
  await page.evaluate(()=>{window.time+=130000;});
  await button('Retry save').click();
  await button('Home').click();
  expect(await page.evaluate(()=>window.finished.activeMs)).toBe(3000);
});

test('last group graduation is visible immediately',async({page})=>{
  await page.evaluate(async()=>{
    window.owner.abort();
    const {exerciseVersion}=await import('/login/practice/coordination/progress.js');
    const scope={student:'one',exerciseVersion};
    const progress=await window.store.load(scope);
    for(const group of Object.values(progress.groups)) group.graduated=true;
    Object.assign(progress.groups[4],{graduated:false,stage:'retrieve',easyDays:['2026-01-01','2026-01-02','2026-01-03']});
    window.store.seed(scope,progress);
    await window.enter('one');
  });
  await page.getByRole('button',{name:'Ready'}).click();
  await page.getByRole('button',{name:'Graduate'}).click();
  await expect(page.getByText('All groups graduated')).toBeVisible();
});
