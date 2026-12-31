import { test, expect } from '@playwright/test';
import { serveSite } from './site.js';

function button(page, name) {
  return page.getByRole('button',{name,exact:true});
}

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
    const {exerciseVersion}=await import('/login/practice/coordination/progress.js');
    window.scope={student:'one',exerciseVersion};
    window.delayAction = action => {
      const apply = store.apply;
      store.apply = async (account, operation) => {
        if (operation.action === action) {
          store.apply = apply;
          await new Promise(resolve => { window.acknowledge = resolve; });
        }
        return apply(account, operation);
      };
    };
    window.time = 0;
    window.enter = async student => {
      window.owner = new AbortController();
      await openCoordinationSheet(document.querySelector('main'),{
        student, store, recall:window.completeSet && {complete:window.completeSet,afterAcceptance:window.completeSet}, signal:owner.signal, now:()=>window.time, random:()=>0.999,
        onHome:result=>{window.finished=result;},
        clickFactory:onInterrupt=>{
          window.interruptAudio=onInterrupt;
          return {start:async bpm=>{window.clickedBPM=bpm;return window.audioAvailable;},
            play:ms=>{window.audioRemaining=ms;}, stop:()=>{window.clickedBPM=null;window.audioRemaining=0;}};
        },
      });
    };
  });
});

test('orange sheet resumes deliberately, retries unavailable audio and disposes with its owner', async ({page}) => {
  await page.evaluate(()=>window.enter('one'));
  await button(page,'Faster').click();await button(page,'Faster').click();await button(page,'Ready').click();
  await expect(page.getByAltText('Score for bar 4')).toBeVisible();
  expect(await page.locator('img').evaluate(async img=>{await img.decode();return img.naturalWidth;})).toBeGreaterThan(0);
  await button(page,'Metronome').click();await expect(page.getByRole('status')).toContainText('Audio unavailable');
  await page.evaluate(()=>{window.audioAvailable=true;window.time+=1000;});
  await button(page,'Metronome').click();expect(await page.evaluate(()=>window.clickedBPM)).toBe(60);
  await page.evaluate(()=>{window.interruptAudio();window.time+=150000;});
  await expect(button(page,'Resume')).toBeVisible();
  await expect(button(page,'Correct')).toBeHidden();
  await button(page,'Resume').click();await expect(page.getByText('119 s · 60 BPM')).toBeVisible();
  await button(page,'Correct').click();await button(page,'Home').click();
  expect(await page.evaluate(()=>window.finished.activeMs)).toBe(1000);
  await page.evaluate(()=>window.enter('one'));
  await expect(page.getByText('Quarter note = 60 BPM')).toBeVisible();await button(page,'Ready').click();
  await expect(page.getByText(/1\/5 correct/)).toBeVisible();
  await page.evaluate(()=>window.owner.abort());await expect(page.locator('main')).toBeEmpty();
  await page.evaluate(()=>window.enter('two'));await expect(page.getByText('Quarter note = 50 BPM')).toBeVisible();
  await button(page,'Ready').click();await expect(page.getByText(/0\/5 correct/)).toBeVisible();
});

test('a failed save silences audio, preserves active time and keeps Home available',async({page})=>{
  await page.evaluate(()=>window.enter('one'));
  await button(page,'Ready').click();
  await page.evaluate(()=>{
    window.audioAvailable=true;
    window.time=3000;
    window.store.apply=async()=>{throw new Error('offline');};
  });
  await button(page,'Metronome').click();
  await button(page,'Correct').click();
  await expect(button(page,'Retry save')).toBeEnabled();
  expect(await page.evaluate(()=>window.clickedBPM)).toBeNull();
  await page.evaluate(()=>{window.time+=130000;});
  await button(page,'Retry save').click();
  await button(page,'Home').click();
  expect(await page.evaluate(()=>window.finished.activeMs)).toBe(3000);
});

test('last group graduation is visible immediately',async({page})=>{
  await page.evaluate(async()=>{
    const progress=await window.store.load(window.scope);
    for(const group of Object.values(progress.groups)) group.graduated=true;
    Object.assign(progress.groups[4],{graduated:false,stage:'retrieve',easyDays:['2026-01-01','2026-01-02','2026-01-03']});
    window.store.seed(window.scope,progress);
    await window.enter('one');
  });
  await button(page,'Ready').click();
  await button(page,'Graduate').click();
  await expect(page.getByText('All groups graduated')).toBeVisible();
});

test('unavailable score blocks timing and ratings but allows Home',async({page})=>{
  await page.route('**/cards/mozart-k545-1-orange/*m21-*.png',route=>route.abort());
  await page.evaluate(async()=>{await window.enter('one');window.time+=10000;});
  await expect(page.getByText(/Score unavailable/)).toBeVisible();
  for(const name of ['Ready','Correct','Resume']) await expect(button(page,name)).toBeHidden();
  await button(page,'Home').click();
  expect(await page.evaluate(()=>[window.finished.activeMs,window.store.writes.length])).toEqual([0,0]);
});

test('a pending rating mutes scheduled beats and a pause survives acknowledgment',async({page})=>{
  await page.evaluate(()=>window.enter('one'));
  await button(page,'Ready').click();
  await page.evaluate(()=>{
    window.audioAvailable=true;
    window.time=4000;
    window.delayAction('correct');
  });
  await button(page,'Metronome').click();
  expect(await page.evaluate(()=>window.audioRemaining)).toBe(116000);
  await button(page,'Correct').click();
  expect(await page.evaluate(()=>window.audioRemaining)).toBe(0);
  await button(page,'Pause').click();
  await page.evaluate(()=>{window.time+=120000;window.acknowledge();});
  await expect(button(page,'Resume')).toBeEnabled();
  await expect(page.getByText('116 s · 50 BPM')).toBeVisible();
  await expect(page.getByText(/1\/5 correct/)).toBeVisible();
});

test('delayed group opens mute the click without changing the toggle',async({page})=>{
  await page.evaluate(async()=>{
    window.audioAvailable=true;
    const progress=await window.store.load(window.scope);
    progress.groups[4].streak=4;
    window.store.seed(window.scope,progress);
    await window.enter('one');
  });
  await button(page,'Ready').click();
  await button(page,'Metronome').click();
  await page.evaluate(()=>window.delayAction('open'));
  await button(page,'Correct').click();
  await expect(page.getByText('Opening group…')).toBeVisible();
  expect(await page.evaluate(()=>window.audioRemaining)).toBe(0);
  await page.evaluate(()=>window.acknowledge());
  await expect(button(page,'Metronome')).toHaveAttribute('aria-pressed','true');
  expect(await page.evaluate(()=>window.audioRemaining)).toBe(120000);
});

test('green recall mutes the live click and restores it on early advancement',async({page})=>{
  await page.evaluate(async()=>{
    window.audioAvailable=true;
    window.completeSet=resume=>{window.finishRecall=resume;return true;};
    const progress=await window.store.load(window.scope);
    progress.groups[4].streak=4;
    window.store.seed(window.scope,progress);
    await window.enter('one');
  });
  await button(page,'Ready').click();
  await button(page,'Metronome').click();
  await button(page,'Correct').click();
  expect(await page.evaluate(()=>window.audioRemaining)).toBe(0);
  await page.evaluate(()=>window.finishRecall());
  await expect(button(page,'Metronome')).toHaveAttribute('aria-pressed','true');
  await expect.poll(()=>page.evaluate(()=>window.audioRemaining)).toBe(120000);
});
