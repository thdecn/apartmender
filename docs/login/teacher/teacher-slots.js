import { allowedInSlot, editSlot, requestedSlot, slotCatalogue } from './slot-plan.js?material=1&focus=1&coordination=1';

const handNames = {together:'Hands together', left:'Left hand', right:'Right hand'};

export function createTeacherSlots({data, studentId, onDenied, onSessionUnavailable, refreshDetail}) {
  const section = document.querySelector('#teacher-slots');
  const form = section.querySelector('form');
  const fields = section.querySelector('fieldset');
  const rows = section.querySelector('.slot-rows');
  const status = section.querySelector('[role=status]');
  const save = form.querySelector('[type=submit]');
  const discard = section.querySelector('.reload-plan');
  let epoch = 0, owner = null, episode = null, revision = null, drafts = [];
  let catalogue = new Map(), dirty = false, conflict = false;

  function suspend(forget = false) {
    epoch++;
    fields.disabled = true;
    section.hidden = true;
    if (forget) {
      owner = episode = revision = null; drafts = []; dirty = conflict = false;
      rows.replaceChildren(); status.textContent = '';
    }
  }

  function updateEditControls() {
    save.disabled = !dirty || conflict;
    discard.hidden = !dirty;
    for (const row of rows.children) row.disabled = conflict;
  }

  function render() {
    rows.replaceChildren();
    drafts.forEach((draft, index) => {
      const row = document.querySelector('#practice-slot-row').content.firstElementChild.cloneNode(true);
      row.querySelector('legend').textContent = 'Slot ' + (index + 1);
      const select = row.querySelector('[name=piece]');
      const hand = row.querySelector('[name=hands]');
      const piece = catalogue.get(draft.slug);
      select.add(new Option('Empty slot', ''));
      for (const [slug, entry] of catalogue) {
        if (allowedInSlot(slug, index + 1)) select.add(new Option(entry.label, slug));
      }
      if (draft.slug && (!piece || !allowedInSlot(draft.slug, index + 1))) select.add(new Option(draft.slug + ' (existing assignment)', draft.slug));
      select.value = draft.slug;
      const available = new Set(piece?.supportedHands ?? []);
      if (draft.slug) available.add(draft.hands);
      for (const value of available) hand.add(new Option(handNames[value], value));
      hand.value = draft.hands;
      hand.disabled = !piece || available.size < 2;
      for (const name of ['firstBar','lastBar']) {
        const input = row.querySelector('[name=' + name + ']');
        input.value = draft[name]; input.disabled = !piece || piece.deck === true;
        input.oninput = () => { draft[name] = input.value; changed(); };
      }
      row.querySelector('small').textContent = piece?.deck ? 'Fixed practice deck · Hands together' : piece
        ? `Written bars ${piece.wholePiece.firstBar}–${piece.wholePiece.lastBar}. Leave both blank for the whole piece.` : '';
      select.onchange = () => {
        drafts[index] = {...editSlot(null), slug:select.value};
        changed(); render(); rows.children[index].querySelector('[name=piece]').focus();
      };
      hand.onchange = () => { draft.hands = hand.value; changed(); };
      for (const [action, step] of [['up',-1], ['down',1]]) {
        const button = row.querySelector('[data-move=' + action + ']');
        const other = index + step;
        button.disabled = other < 0 || other >= drafts.length ||
          !allowedInSlot(draft.slug, other + 1) || !allowedInSlot(drafts[other].slug, index + 1);
        button.onclick = () => {
          [drafts[other], drafts[index]] = [drafts[index], drafts[other]];
          changed(); render(); rows.children[other].querySelector('[name=piece]').focus();
        };
      }
      rows.append(row);
    });
    updateEditControls();
  }

  function adopt(plan) {
    dirty = conflict = false;
    revision = plan.revision;
    drafts = plan.slots.map(editSlot);
  }

  function changed() {
    dirty = true;
    if (!conflict) status.textContent = '';
    updateEditControls();
  }

  function show(plan, pieces, actor, episodeId) {
    if (owner !== actor || episode !== episodeId) suspend(true);
    owner = actor; episode = episodeId; section.hidden = false;
    if (plan.outcome !== 'plan' || !pieces.length) {
      fields.disabled = true; status.textContent = 'Practice slots are unavailable. Refresh to try again.'; return;
    }
    try { catalogue = slotCatalogue(pieces); } catch {
      fields.disabled = true; status.textContent = 'Could not load the piece catalogue.'; return;
    }
    if (!dirty) {
      if (revision !== plan.revision) status.textContent = '';
      adopt(plan);
    } else if (plan.revision !== revision) markConflict();
    fields.disabled = false; render();
  }

  function markConflict() {
    conflict = true;
    status.textContent = 'The saved plan changed. Your draft is retained. Load the saved plan before editing again.';
    updateEditControls();
  }

  discard.onclick = async () => {
    // Replace the draft only after the new read succeeds under the same identity.
    const request = ++epoch; fields.disabled = true;
    const plan = await data.readTeacherSlots(studentId);
    if (!await authorized(request, plan)) return;
    if (plan.outcome !== 'plan') {
      fields.disabled = false; status.textContent = 'Could not load the saved plan. Your draft is retained.'; return;
    }
    adopt(plan);
    fields.disabled = false; render(); status.textContent = 'Saved plan loaded.';
    void refreshDetail();
  };

  async function authorized(request, result) {
    const identity = await data.sessionIdentity();
    if (request !== epoch) return false;
    if (identity.outcome === 'auth_unavailable') { onSessionUnavailable(); return false; }
    if (identity.outcome !== 'authenticated' || identity.userId !== owner ||
        ['account_denied','unauthenticated'].includes(result?.outcome)) { onDenied(); return false; }
    return true;
  }

  form.onsubmit = async event => {
    event.preventDefault();
    if (fields.disabled || !dirty || conflict) return;
    const slots = [];
    for (const [index, draft] of drafts.entries()) {
      try { slots.push(requestedSlot(draft, catalogue, index + 1)); }
      catch (error) { status.textContent = 'Slot ' + (index + 1) + ': ' + error.message; return; }
    }
    const request = ++epoch; fields.disabled = true; status.textContent = 'Saving practice slots…';
    if (!await authorized(request)) return;
    const plan = await data.publishTeacherSlots(studentId, revision, slots);
    if (!await authorized(request, plan)) return;
    fields.disabled = false;
    if (plan.outcome === 'stale_revision') { markConflict(); return; }
    if (plan.outcome !== 'plan') {
      status.textContent = plan.outcome === 'invalid_slots' ? 'Check the piece, hands and bars. Your draft is retained.'
        : 'Save could not be confirmed. Your draft is retained.'; return;
    }
    adopt(plan);
    render(); status.textContent = 'Practice slots saved.';
    void refreshDetail();
  };
  return {suspend, show};
}
