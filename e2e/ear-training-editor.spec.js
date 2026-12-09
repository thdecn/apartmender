import { test, expect } from '@playwright/test';
import { serveSite } from './site.js';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
let site, errors, privateCalls;
const hit = (page, index) => page.locator(`.score-viewport [data-note-id="e${index}"]`);
const button = (page, name) => page.getByRole('button', { name, exact: true });
const selection = page => page.locator('[data-selection]');
async function open(page) {
  await page.goto(`${site.origin}/editor-test`);
  await expect(page.locator('.score-viewport > svg')).toBeVisible();
  await expect(page.locator('[data-score]')).toHaveAttribute('aria-busy', 'false');
}
test.beforeEach(async ({ page }) => {
  site = await serveSite(); errors = []; privateCalls = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => { if (/supabase|\/auth\/|\/rest\/v1|\/login\//.test(r.url()) || r.method() !== 'GET') privateCalls.push(r.url()); });
  await page.addInitScript(() => {
    localStorage.setItem('private-sentinel', 'unchanged'); sessionStorage.setItem('private-sentinel', 'unchanged');
    window.audioStarts = 0; window.storageReads = 0; window.storageWrites = 0;
    window.AudioContext = class { constructor() { window.audioStarts++; throw Error('Edits must be silent'); } };
    const get = Storage.prototype.getItem, set = Storage.prototype.setItem;
    Storage.prototype.getItem = function (...args) { window.storageReads++; return get.apply(this, args); };
    Storage.prototype.setItem = function (...args) { window.storageWrites++; return set.apply(this, args); };
  });
  await page.route(`${site.origin}/editor-test`, route => route.fulfill({ contentType: 'text/html', body: `<!doctype html>
    <meta name="viewport" content="width=device-width, initial-scale=1"><style>body{font:16px/1.45 system-ui;margin:0}main{box-sizing:border-box;max-width:740px;margin:auto;padding:16px}</style>
    <link rel="stylesheet" href="/notation/score-renderer.css"><link rel="stylesheet" href="/ear-training/notation-editor.css">
    <main><div id="editor"></div></main><script type="module">
    import {createExerciseEditor} from '/ear-training/notation-editor.js';
    import * as model from '/ear-training/exercise-model.js';
    window.model=model; window.edits=[];
    window.editor=createExerciseEditor(document.querySelector('#editor'),{onEdit:edit=>{
      edits.push(edit); window.exercise=model.editAnswer(exercise,edit.noteId,edit.action,edit.value);
      window.pending=editor.render(exercise);
    }});
    window.install=(kind='transcription',clef='treble',key={fifths:1,mode:'major'})=>{
      const notes=['G','A','F','F','G','A','B','G'].map((step,i)=>({noteId:'e'+i,step,alter:0,octave:clef==='bass'?3:4}));
      window.exercise=model.createExercise({kind,key,clef,notes});
      window.original=model.originalEvents(exercise); window.submitted=model.submitAnswer(exercise);
      return window.pending=editor.render(exercise);
    }; install();</script>` }));
});
test.afterEach(async ({ page }) => {
  try {
    expect(errors).toEqual([]); expect(privateCalls).toEqual([]);
    expect(await page.evaluate(() => [audioStarts, storageReads, storageWrites])).toEqual([0, 0, 0]);
    expect(await page.evaluate(() => [localStorage.length, sessionStorage.length,
      localStorage.getItem('private-sentinel'), sessionStorage.getItem('private-sentinel')])).toEqual([1, 1, 'unchanged', 'unchanged']);
  } finally { await page.close(); await site.close(); }
});

test('real touch/keyboard selection, locked reference and every pitch control stay silent and preserve snapshots', async ({ page }) => {
  await open(page); await hit(page, 0).tap(); await expect(selection(page)).toContainText('locked reference');
  await expect(button(page, 'F')).toBeDisabled(); await expect(button(page, 'Natural ♮')).toBeDisabled();
  await hit(page, 2).tap();
  for (const letter of 'CDEFGAB') {
    await button(page, letter).click(); await expect(button(page, letter)).toHaveAttribute('aria-pressed', 'true');
    await expect(hit(page, 2)).toHaveAttribute('aria-pressed', 'true');
  }
  await button(page, 'F').click();
  expect(await page.evaluate(() => model.resolveNotes(exercise.answer,exercise.key)[2].midi)).toBe(66);
  await button(page, 'Natural ♮').click(); expect(await page.evaluate(() => model.resolveNotes(exercise.answer,exercise.key)[2].midi)).toBe(65);
  await button(page, 'Follow key signature').click(); expect(await page.evaluate(() => model.resolveNotes(exercise.answer,exercise.key)[2].midi)).toBe(66);
  await button(page, 'Octave down').click(); await expect(selection(page)).toContainText('F3'); await expect(button(page, 'Octave down')).toBeDisabled();
  await button(page, 'Octave up').click(); await button(page, 'Octave up').click();
  await expect(selection(page)).toContainText('F5'); await expect(button(page, 'Octave up')).toBeDisabled();
  await button(page, 'Flat ♭').click(); await button(page, 'Sharp ♯').click();
  await hit(page, 3).focus(); await page.keyboard.press('Enter');
  await expect(selection(page)).toHaveText(/^Note 4:/); await expect(hit(page, 3)).toBeFocused();
  expect(await page.evaluate(() => JSON.stringify(model.originalEvents(exercise))===JSON.stringify(original))).toBe(true);
  expect(await page.evaluate(() => submitted.events.every(n=>n.midi===67))).toBe(true);
});

test('correction exposes accidentals only, repairs octave-scoped carry and permits selecting every note', async ({ page }) => {
  await open(page); await page.evaluate(() => install('correction'));
  await expect(page.locator('[data-pitch]')).toBeHidden();
  for (let i=0;i<8;i++) { await button(page, `Select note ${i+1}`).click(); await expect(selection(page)).toHaveText(new RegExp(`^Note ${i+1}:`)); }
  await hit(page, 2).tap(); await button(page, 'Natural ♮').click();
  expect(await page.evaluate(() => model.submitAnswer(exercise).correct)).toBe(true);
  await button(page, 'Follow key signature').click();
  expect(await page.evaluate(() => model.submitAnswer(exercise).wrongNoteIds)).toEqual(['e2','e3']);
  expect(await page.evaluate(() => edits.every(e=>e.action==='accidental'))).toBe(true);
});

test('newer SVG selection wins while an edit waits for fonts, preserving toolbar and focus', async ({ page }) => {
  await open(page); await hit(page, 2).tap();
  await page.evaluate(() => {
    let release, entered; const gate=new Promise(r=>{release=r}); window.waitingFonts=new Promise(r=>{entered=r});
    window.releaseFonts=release; Object.defineProperty(document.fonts,'ready',{configurable:true,get(){entered();return gate}});
  });
  await button(page, 'F').click(); await page.evaluate(() => waitingFonts);
  await hit(page, 4).tap(); await expect(selection(page)).toHaveText(/^Note 5:/);
  await page.evaluate(() => releaseFonts()); await expect(page.locator('[data-score]')).toHaveAttribute('aria-busy','false');
  await expect(hit(page, 4)).toHaveAttribute('aria-pressed','true'); await expect(hit(page,4)).toBeFocused();
  await expect(page.locator('[data-positions] [aria-pressed=true]')).toHaveAttribute('data-note-id','e4');
  await button(page,'B').click(); await expect(selection(page)).toHaveText(/^Note 5: B4/);
});

test('cold numbered selection and rapid edits render only the latest answer', async ({ page }) => {
  let release, entered; const gate=new Promise(r=>{release=r}), waiting=new Promise(r=>{entered=r});
  await page.route('**/vendor/verovio/verovio-module.mjs',async route=>{entered();await gate;await route.continue()});
  await page.goto(`${site.origin}/editor-test`,{waitUntil:'domcontentloaded'}); await waiting;
  await button(page,'Select note 6').click(); await button(page,'F').click();
  await button(page,'Natural ♮').click(); await button(page,'Sharp ♯').click(); release();
  await expect(page.locator('.score-viewport > svg')).toBeVisible();
  await expect(page.locator('[data-score]')).toHaveAttribute('aria-busy','false');
  await expect(selection(page)).toHaveText(/^Note 6: F4; sharp/);
  await expect(hit(page,5)).toHaveAttribute('aria-pressed','true');
});

test('new exercise and disposal fence pending engraving and discard old selection/controls', async ({ page }) => {
  await open(page); await hit(page,2).tap();
  await page.evaluate(() => {
    let release, entered; const gate=new Promise(r=>{release=r});window.waitingFonts=new Promise(r=>{entered=r});
    window.releaseFonts=release;Object.defineProperty(document.fonts,'ready',{configurable:true,get(){entered();return gate}});
  });
  await button(page,'F').click();await page.evaluate(()=>waitingFonts);
  await page.evaluate(()=>{void install('correction','bass')});
  await expect(page.locator('[data-pitch]')).toBeHidden();await expect(selection(page)).toHaveText(/^Note 1: G3/);
  await button(page,'Select note 7').click();await page.evaluate(()=>releaseFonts());
  await expect(page.locator('[data-score]')).toHaveAttribute('aria-busy','false');await expect(hit(page,6)).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('[data-context]')).toContainText('Bass clef');
  await page.evaluate(()=>{void editor.render(exercise);editor.dispose();editor.dispose()});
  await expect(page.locator('#editor')).toBeEmpty();
  expect(await page.evaluate(async()=>await editor.render(exercise))).toEqual({outcome:'cancelled'});
});

test('accepted portrait/landscape layouts keep 44px controls and selected engraved targets', async ({ page, browserName }) => {
  await open(page);
  for (const [width,height] of [[320,740],[390,844],[844,390]]) {
    await page.setViewportSize({width,height});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    const sizes=await page.locator('#editor button:visible').evaluateAll(nodes=>nodes.map(n=>[n.getBoundingClientRect().width,n.getBoundingClientRect().height]));
    expect(sizes.every(([w,h])=>w>=44&&h>=44)).toBe(true);
    await hit(page,3).tap();await expect(hit(page,3)).toHaveAttribute('aria-pressed','true');
    await expect(selection(page)).toHaveText(/^Note 4:/);
    if(width===390)await page.screenshot({path:`/private/tmp/ear10-${browserName}-portrait.png`,fullPage:true});
  }
});

test('all supported key/mode/clef/kind contexts retain silent natural and signature-reset semantics', async ({ page }) => {
  await open(page);
  for (const fifths of [-2,-1,0,1,2]) for (const mode of ['major','minor']) for (const clef of ['treble','bass']) for (const kind of ['transcription','correction']) {
    await page.evaluate(([kind,clef,key])=>install(kind,clef,key),[kind,clef,{fifths,mode}]);
    await button(page,'Select note 7').click();
    if(kind==='transcription')await button(page,'B').click();
    await button(page,'Natural ♮').click();
    expect(await page.evaluate(()=>model.resolveNotes(exercise.answer,exercise.key)[6].alter)).toBe(0);
    await button(page,'Follow key signature').click();
    expect(await page.evaluate(()=>model.resolveNotes(exercise.answer,exercise.key)[6].alter)).toBe(fifths<0?-1:0);
    await expect(page.locator('[data-score]')).toHaveAttribute('aria-busy','false');
    await expect(hit(page,6)).toHaveAttribute('aria-pressed','true');
    await expect(page.locator('[data-context]')).toContainText(`${clef==='bass'?'Bass':'Treble'} clef`);
  }
});
