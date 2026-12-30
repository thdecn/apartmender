import { test, expect } from '@playwright/test';
import { serveSite } from './site.js';
import { mockAdapter, studentId } from './teacher-fixture.js';

const bach = 'bach-bwv-779-invention-no-8';
const chopin = 'chopin-op28-no4-prelude';
const arabesque = 'burgmuller-op-100-no-2-arabesque';
const slot = (page, n) => page.getByRole('group', {name:'Slot ' + n, exact:true});
const save = page => page.getByRole('button', {name:'Save practice slots'});
const message = page => page.locator('#teacher-slots [role=status]');
let site;
async function seedSlotPlan(page, saved) {
  await page.addInitScript(plan => { window.addEventListener('DOMContentLoaded', () => { teacherTest.slotPlan = plan; }); }, saved);
}

test.beforeEach(async ({page}) => {
  site = await serveSite();
  await mockAdapter(page);
  await page.goto(site.origin + '/login/teacher/student/?student=' + studentId);
  await expect(slot(page,1)).toBeVisible();
});
test.afterEach(async () => { await site.close(); });

test('overlapping hands retain written ranges, positions and weekly notes across reload', async ({page}) => {
  for (const [n, hand, first, last] of [[1,'right','1','8'],[2,'left','4','6']]) {
    const row = slot(page,n);
    await row.getByLabel('Piece').selectOption(bach);
    await expect(row.getByLabel('Hands')).toHaveValue('together');
    await row.getByLabel('Hands').selectOption(hand);
    await row.getByLabel('Start bar').fill(first);
    await row.getByLabel('End bar').fill(last);
  }
  await slot(page,2).getByRole('button',{name:'Move up'}).click();
  await save(page).click();
  await expect(message(page)).toHaveText('Practice slots saved.');
  const saved = await page.evaluate(() => teacherTest.slotPlan);
  expect(saved.slots[0].assignmentId).toBe(saved.slots[1].assignmentId);
  expect(saved.slots[0].instructionId).not.toBe(saved.slots[1].instructionId);
  expect(saved.slots).toEqual([
    expect.objectContaining({slug:bach, hands:'left', firstBar:4, lastBar:6}),
    expect.objectContaining({slug:bach, hands:'right', firstBar:1, lastBar:8}), null]);
  await seedSlotPlan(page, saved);
  await page.reload();
  await expect(slot(page,1).getByLabel('Start bar')).toHaveValue('4');
  await expect(slot(page,2).getByLabel('Hands')).toHaveValue('right');
  await slot(page,1).getByLabel('Piece').selectOption('');
  await save(page).click(); await expect(message(page)).toHaveText('Practice slots saved.');
  expect(await page.evaluate(() => teacherTest.slotWrites.at(-1).requested_slots)).toEqual([null, saved.slots[1], null]);
  expect(await page.evaluate(() => teacherTest.publications)).toEqual([]);
});

test('registered hand editions save separate passages and image-only pieces keep hands together', async ({page}) => {
  const passages = [
    {slug:chopin, hands:'right', firstBar:0, lastBar:0},
    {slug:arabesque, hands:'left', firstBar:32, lastBar:33},
  ];
  for (const [index, passage] of passages.entries()) {
    const row = slot(page,index + 1);
    await row.getByLabel('Piece').selectOption(passage.slug);
    await expect(row.getByLabel('Hands').locator('option')).toHaveCount(3);
    await row.getByLabel('Hands').selectOption(passage.hands);
    await row.getByLabel('Start bar').fill(String(passage.firstBar));
    await row.getByLabel('End bar').fill(String(passage.lastBar));
  }
  const imageOnly = slot(page,3);
  await imageOnly.getByLabel('Piece').selectOption('czerny-op-821-no-2');
  await expect(imageOnly.getByLabel('Hands')).toHaveValue('together');
  await expect(imageOnly.getByLabel('Hands')).toBeDisabled();
  await save(page).click();
  await expect(message(page)).toHaveText('Practice slots saved.');
  expect(await page.evaluate(() => teacherTest.slotPlan.slots)).toMatchObject([
    ...passages, {slug:'czerny-op-821-no-2', hands:'together', firstBar:null, lastBar:null},
  ]);
});

test('pickup, inclusive ends, whole-piece defaults and failed saves', async ({page}) => {
  const row = slot(page,1);
  await row.getByLabel('Piece').selectOption(chopin);
  await expect(row).toContainText('Written bars 0–25');
  await expect(row.getByLabel('Hands')).toHaveValue('together');
  for (const [first,last] of [['1',''],['3','2'],['0','26'],['-1','1']]) {
    await row.getByLabel('Start bar').fill(first); await row.getByLabel('End bar').fill(last);
    await save(page).click(); await expect(message(page)).toContainText('Slot 1');
    expect(await page.evaluate(() => teacherTest.slotWrites ?? [])).toEqual([]);
  }
  await row.getByLabel('Start bar').fill('0'); await row.getByLabel('End bar').fill('0');
  await page.evaluate(() => { teacherTest.slotUnavailable = true; });
  await save(page).click(); await expect(message(page)).toContainText('draft is retained');
  await expect(row.getByLabel('End bar')).toHaveValue('0');
  await page.evaluate(() => { teacherTest.slotUnavailable = false; });
  await save(page).click(); await expect(message(page)).toHaveText('Practice slots saved.');
  expect(await page.evaluate(() => teacherTest.slotPlan.slots[0].firstBar)).toBe(0);
  await row.getByLabel('Start bar').fill(''); await row.getByLabel('End bar').fill('');
  await save(page).click(); await expect(message(page)).toHaveText('Practice slots saved.');
  expect(await page.evaluate(() => teacherTest.slotPlan.slots[0])).toMatchObject({hands:'together',firstBar:null,lastBar:null});
});

test('Administrator override survives a stale draft and an unavailable reread', async ({page}) => {
  await slot(page,1).getByLabel('Piece').selectOption(bach);
  await page.evaluate(() => { teacherTest.slotPlan.revision = 'administrator-override'; });
  await save(page).click(); await expect(message(page)).toContainText('saved plan changed');
  await expect(save(page)).toBeDisabled(); await expect(slot(page,1).getByLabel('Piece')).toHaveValue(bach);
  const load = page.getByRole('button',{name:'Load saved plan'});
  await page.evaluate(() => { teacherTest.slotUnavailable = true; });
  await load.click(); await expect(message(page)).toContainText('draft is retained');
  await expect(slot(page,1).getByLabel('Piece')).toHaveValue(bach);
  await page.evaluate(() => { teacherTest.slotUnavailable = false; });
  await load.click(); await expect(slot(page,1).getByLabel('Piece')).toHaveValue('');
  await expect(save(page)).toBeDisabled();
  await slot(page,1).getByLabel('Piece').selectOption(chopin);
  await page.evaluate(() => { teacherTest.slotDenied = true; });
  await save(page).click(); await expect(page.locator('#teacher-content')).toBeHidden();
  await expect(page.locator('.slot-rows .slot')).toHaveCount(0);
});

test('adding and clearing a Piece refreshes the report and score entry, preserving draft notes', async ({page}) => {
  const score = page.getByRole('button',{name:'Open Bach Inv. No. 8 score',exact:true});
  const table = page.locator('#teacher-table');
  const note = page.getByLabel('Note 1 (required)',{exact:true});
  await note.fill('Keep this unsaved lesson note');
  await slot(page,1).getByLabel('Piece').selectOption(bach);
  await save(page).click();
  await expect(score).toBeVisible();
  await expect(table).toContainText('Bach');
  await slot(page,1).getByLabel('Piece').selectOption('');
  await save(page).click(); await expect(table).toContainText('No current Pieces');
  await expect(score).toHaveCount(0);
  await expect(note).toHaveValue('Keep this unsaved lesson note');
});

test('red deck is assignable only as a whole with both hands', async ({page}) => {
  const row = slot(page,1);
  await row.getByLabel('Piece').selectOption('mozart-k545-1-red');
  await expect(row.getByLabel('Hands')).toHaveValue('together');
  for (const label of ['Hands','Start bar','End bar']) await expect(row.getByLabel(label)).toBeDisabled();
  await save(page).click();
  await expect(save(page)).toBeDisabled();
  await expect(row.getByLabel('Piece')).toHaveValue('mozart-k545-1-red');
});

test('fixed coordination deck preserves the other instructions and stays in slot two', async ({page}) => {
  const deck = 'mozart-k545-1-orange';
  const slugs = ['mozart-k545-1-red', deck, bach];
  for (const [index, slug] of slugs.entries()) {
    const select = slot(page,index+1).getByLabel('Piece');
    if (slug === deck) continue;
    await expect(select.locator('option[value="'+deck+'"]')).toHaveCount(0);
    await select.selectOption(slug);
  }
  await slot(page,3).getByLabel('Hands').selectOption('left');
  await slot(page,3).getByLabel('Start bar').fill('4');
  await slot(page,3).getByLabel('End bar').fill('6');
  await save(page).click();
  await expect(message(page)).toHaveText('Practice slots saved.');
  const before = await page.evaluate(() => teacherTest.slotPlan.slots);
  await slot(page,2).getByLabel('Piece').selectOption(deck);
  for (const name of ['Hands','Start bar','End bar']) await expect(slot(page,2).getByLabel(name)).toBeDisabled();
  await save(page).click();
  await expect(save(page)).toBeDisabled();
  await expect(message(page)).toHaveText('Practice slots saved.');
  const saved = await page.evaluate(() => teacherTest.slotPlan);
  const requested = await page.evaluate(() => teacherTest.slotWrites.at(-1).requested_slots);
  expect(requested).toEqual([before[0],{slug:deck,hands:'together',firstBar:null,lastBar:null},before[2]]);
  for (const index of [0,2]) expect(saved.slots[index]).toEqual(before[index]);
  await seedSlotPlan(page, saved);
  await page.reload();
  for (const [index, slug] of slugs.entries()) await expect(slot(page,index+1).getByLabel('Piece')).toHaveValue(slug);
});

test('a stale catalogue cannot move an existing fixed deck out of slot two', async ({page}) => {
  const deck = 'mozart-k545-1-orange';
  await slot(page,2).getByLabel('Piece').selectOption(deck);
  await save(page).click();
  await expect(message(page)).toHaveText('Practice slots saved.');
  const saved = await page.evaluate(() => teacherTest.slotPlan);
  await seedSlotPlan(page, saved);
  await page.route('**/coordination-v1.json', route => route.abort());
  await page.reload();
  await expect(slot(page,2).getByLabel('Piece')).toHaveValue(deck);
  await expect(slot(page,1).getByRole('button',{name:'Move down'})).toBeDisabled();
  await expect(slot(page,2).getByRole('button',{name:'Move up'})).toBeDisabled();
});

test('malformed Coordination bars leave Red and slot three editable', async ({page}) => {
  await page.route('**/coordination-v1.json', async route => {
    const [piece] = await (await route.fetch()).json();
    piece.cards[0] = 'invalid.png';
    piece.cardAssets[0].path = 'cards/' + piece.id + '/invalid.png';
    await route.fulfill({json:[piece]});
  });
  await page.reload();
  await expect(slot(page,1)).toBeVisible();
  await expect(slot(page,2).getByLabel('Piece').locator('option[value="mozart-k545-1-orange"]')).toHaveCount(0);
  await slot(page,1).getByLabel('Piece').selectOption('mozart-k545-1-red');
  await slot(page,3).getByLabel('Piece').selectOption(bach);
  await save(page).click();
  await expect(message(page)).toHaveText('Practice slots saved.');
  const saved = await page.evaluate(() => teacherTest.slotPlan.slots);
  expect(saved[0].slug).toBe('mozart-k545-1-red');
  expect(saved[2].slug).toBe(bach);
});

test('New Material is a fixed whole deck in slot three only', async ({page}) => {
  const slug = 'mozart-k545-1-new-material';
  for (const i of [1,2]) await expect(slot(page,i).locator('option[value="'+slug+'"]')).toHaveCount(0);
  const row = slot(page,3);
  await row.getByLabel('Piece').selectOption(slug);
  await expect(row.getByLabel('Hands')).toHaveValue('together');
  for (const label of ['Hands','Start bar','End bar']) await expect(row.getByLabel(label)).toBeDisabled();
  await save(page).click();
  await expect(save(page)).toBeDisabled();
  await expect(row.getByLabel('Piece')).toHaveValue(slug);
});
