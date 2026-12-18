import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createLocalTeacherFixture } from '../test/local-supabase-fixture.js';
import { serveSite } from './site.js';

test('an open Student practice visit survives Teacher removal and replacement on local Sludge', async ({page}) => {
  test.setTimeout(120_000);
  const fixture = await createLocalTeacherFixture();
  const {config, userId, identities, query} = fixture;
  const slug = 'bach-bwv-779-invention-no-8';
  const manifest = await readFile(new URL('../docs/scores/'+slug+'/score-index.json', import.meta.url));
  const index = JSON.parse(manifest);
  const ordinals = index.measures.map(m => m.notes.map(n => n.sourceNoteOrdinal));
  query(`select app_private.register_fingering_edition_v1('${slug}','${index.editionId}',
    '${createHash('sha256').update(manifest).digest('hex')}','${JSON.stringify(ordinals)}')`);

  async function teacherRpc(name, args) {
    const response = await fetch(config.projectUrl+'/rest/v1/rpc/'+name, {method:'POST',
      headers:{apikey:config.publishableKey, Authorization:'Bearer '+identities.TeacherA.session.access_token,
        'Content-Type':'application/json'}, body:JSON.stringify({target_student_id:userId,...args})});
    expect(response.ok, name+' status '+response.status).toBe(true);
    return response.json();
  }
  async function publish(slot) {
    const plan = await teacherRpc('teacher_student_practice_slots_v1',{});
    const result = await teacherRpc('teacher_publish_practice_slots_v1',{
      expected_revision:plan.revision, requested_slots:[slot,null,null]});
    expect(result.outcome).toBe('plan');
    return result.slots[0];
  }
  const assignment = {slug,hands:'left',firstBar:4,lastBar:6};
  const replacement = {slug:'czerny-op-821-no-2',hands:'together',firstBar:null,lastBar:null};
  const site = await serveSite();
  try {
    let slot = await publish(assignment);
    await page.setViewportSize({width:1024,height:768});
    await page.goto(site.origin+'/login/');
    await page.getByLabel('Email').fill(fixture.email);
    await page.getByLabel('Password',{exact:true}).fill(fixture.password);
    await page.getByRole('button',{name:'Continue'}).click();
    const bach = page.getByRole('button',{name:/Slot 1 .*Left hand .*Bars 4–6/});
    const saved = () => expect(page.locator('.fingering-status')).toContainText('Fingerings saved');
    const score = async () => {
      for (let n=0; n<3; n++) await page.locator('#good-btn').click();
      await page.locator('#advance-btn').click();
    };
    for (const nextSlot of [null,replacement]) {
      let offline = true;
      const deliveries = [];
      const timingRoute = '**/rest/v1/rpc/student_ingest_practice_session_v2';
      await page.route(timingRoute, async route => {
        if (route.request().method() !== 'POST') return route.continue();
        if (offline) return route.abort();
        const response = await route.fetch();
        deliveries.push({event:route.request().postDataJSON().payload, result:await response.json()});
        if (deliveries.length === 1) return route.abort();
        await route.fulfill({response});
      });
      await bach.click(); await saved();
      await publish(nextSlot);
      await score(); await saved();
      await expect(page.locator('#card-meta')).toContainText('m. 5');
      const edits = [];
      for (const [prefix,finger] of [['m000005-',nextSlot ? '2' : '3'],['m000006-',nextSlot ? '3' : '4']]) {
        const target = page.locator('.score-viewport [data-note-id^="'+prefix+'"]').first();
        const note = await target.getAttribute('data-note-id');
        await target.click();
        const ack = page.waitForResponse(r => r.url().endsWith('/rpc/student_save_fingering_visit_note_v1') && r.request().method()==='POST');
        await page.getByRole('button',{name:finger,exact:true}).click();
        const result = await (await ack).json();
        expect(result).toMatchObject({outcome:'saved',current:{noteId:note,hand:'L',finger:Number(finger)}});
        await saved();
        edits.push({note,finger});
      }
      const refreshed = page.waitForResponse(r=>r.url().endsWith('/rpc/student_fingering_visit_card_v1') && r.request().method()==='POST');
      await page.getByRole('button',{name:'Reload fingerings'}).click();
      const {overrides} = await (await refreshed).json();
      for (const {note,finger} of edits) {
        expect(overrides).toContainEqual(expect.objectContaining({noteId:note,hand:'L',finger:Number(finger)}));
        await expect(page.locator('[data-fingering-for="'+note+'"]')).toHaveText(finger);
      }
      await expect(page.locator('#practice-timer-value')).not.toHaveText('0:00');
      if (nextSlot) {
        // Home cannot learn the replacement while the plan read is offline.
        const planRoute = '**/rest/v1/rpc/student_practice_slots_v1';
        await page.route(planRoute, route => route.abort());
        const missedPlan = page.waitForEvent('requestfailed', r=>r.url().endsWith('/rpc/student_practice_slots_v1'));
        await page.getByRole('button',{name:'Back home',exact:true}).click();
        await missedPlan;
        await page.unroute(planRoute);
        await page.evaluate(()=>window.dispatchEvent(new Event('online')));
      }
      else { await score(); await saved(); await score(); }
      await expect(page.locator('#home')).toBeVisible();
      await expect(bach).toHaveCount(0);
      if (nextSlot) await expect(page.getByRole('button',{name:/Slot 1 .*Hands together/})).toBeVisible();
      await expect(page.locator('#retry-sync')).toBeVisible();
      expect(query(`select count(*) from public.practice_sessions where instruction_id='${slot.instructionId}'`)).toBe('0');
      offline = false;
      await page.locator('#retry-sync').click();
      await expect.poll(()=>deliveries.length).toBe(1);
      await page.locator('#retry-sync').click();
      await expect.poll(()=>deliveries.length).toBe(2);
      expect(deliveries.map(d=>d.result.outcome)).toEqual(['accepted','duplicate']);
      const event = deliveries[0].event;
      expect(deliveries[1].event).toEqual(event);
      expect(event).toMatchObject({assignmentId:slot.assignmentId,instructionId:slot.instructionId});
      expect(event.durationSeconds).toBeGreaterThan(0);
      expect(query(`select count(*) from public.practice_sessions s join app_private.practice_instructions i on i.id=s.instruction_id
        where s.student_id='${userId}' and s.event_id='${event.eventId}' and s.duration_seconds=${event.durationSeconds}
        and i.hands='left' and i.first_bar=4 and i.last_bar=6`)).toBe('1');
      await expect.poll(()=>query(`select count(*) from app_private.practice_fingering_visits where student_id='${userId}'`)).toBe('0');
      await page.unroute(timingRoute);
      await page.reload(); await expect(page.locator('#pieces-section')).toBeVisible();
      await expect(bach).toHaveCount(0);
      slot = await publish(assignment);
      await page.reload(); await expect(bach).toBeVisible();
    }
  } finally { await site.close(); }
});
