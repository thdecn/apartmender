import { loadNotationEdition } from '../../notation/load-edition.js';
import { createFingeringControls } from '../fingering-controls.js';
import { notationPilot } from '../notation-pilot.js';

// Private presentation injected into the existing host; it owns no Practice state.
export function createFingeringCard({ browserData, visitContext, loadEdition = loadNotationEdition }) {
  let generation = 0, renderer, view, edition, controller, selected = null, active = null;
  const panel = document.createElement('div'), scoreArea = document.createElement('div');
  const editor = createFingeringControls({onSave:(id,operation)=>{void view?.save(id,operation);},onRetry:id=>{void view?.retry(id);}});
  const {element:controls,status} = editor;
  const reload=document.createElement('button'),footer=document.createElement('div');
  let snapshot=null;
  footer.className='fingering-footer';panel.className='fingering-card';
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.hidden = true;
  retry.textContent = 'Retry unsaved fingerings';
  retry.onclick = () => {
    for (const draft of snapshot?.drafts ?? []) {
      if (draft.status === 'unsaved') void view?.retry(draft.noteId);
    }
  };
  function updateControls() {
    editor.show(snapshot,selected,edition?.score.index);
    const drafts = snapshot?.drafts ?? [];
    reload.hidden = footer.parentNode !== panel && drafts.length > 0;
    retry.hidden = footer.parentNode === panel || !drafts.some(d => d.status === 'unsaved');
    if (!retry.hidden) status.textContent = 'Fingering unsaved. Retry before leaving this card.';
  }
  function select(id){selected=id;updateControls();}
  reload.type='button';reload.textContent='Reload fingerings';
  reload.addEventListener('click',()=>{
    if (!active) return;
    if (snapshot?.drafts?.length && !window.confirm('Discard pending fingering edits and reload saved fingerings?')) return;
    void show(active);
  });
  footer.append(status,reload,retry);panel.append(scoreArea,controls,footer);
  // Note clicks must reach the renderer instead of starting the host's swipe capture.
  for (const type of ['pointerdown','pointerup']) panel.addEventListener(type, event => {
    if (event.target.closest('[data-note-id],button,select,label')) event.stopPropagation();
  });
  function reset(keepEdition = false) {
    generation++; controller?.abort(); renderer?.destroy(); renderer = null;
    view?.destroy(); view = null;
    if (!keepEdition) { edition?.release(); edition = null; }
    selected = null; snapshot = null; active = null; editor.unavailable(''); reload.hidden = false; retry.hidden = true; panel.remove();
  }
  async function show(input) {
    input.onDisplay?.(false);
    const retained = active?.piece.assignmentId === input.piece.assignmentId ? selected : null;
    const keepEdition = edition?.version === input.piece.notation?.version;
    reset(keepEdition); active = input; selected = retained;
    const request = generation; controller = new AbortController();
    const stale = () => request !== generation;
    input.container.append(panel); controls.hidden = true; reload.disabled = true; scoreArea.replaceChildren();
    status.textContent = 'Loading latest fingerings…';
    try {
      const loaded = edition ?? await loadEdition(input.piece, {signal:controller.signal});
      if (stale()) { loaded.release(); return; }
      edition = loaded;
      const hands = input.piece.hands ?? 'together';
      if (hands !== 'together' && !edition.descriptor.supportedHands?.includes(hands))
        throw Error('This edition cannot display the assigned hand.');
      const card = edition.projectMeasureCard(edition.score, edition.descriptor.cards[input.cardIndex].measureId, hands);
      if (![...card.currentNoteIds,...card.previewNoteIds].includes(selected)) selected = null;
      const style = document.createElement('style'); style.textContent = edition.css; scoreArea.append(style);
      const target = document.createElement('div'); scoreArea.append(target);
      renderer = edition.createScoreRenderer(target, {onSelect:select});
      const render = async data => {
        if (stale()) return;
        snapshot = data;
        if (data.outcome !== 'fingerings') {
          input.onDisplay?.(false); controls.hidden = true; renderer?.destroy();
          retry.hidden = true; reload.hidden = false;
          status.textContent = 'Fingering access changed. Return Home and reopen this Piece to edit. Only one personalized score can be edited per login.'; return;
        }
        const overrides = Object.fromEntries(data.overrides.map(row => [row.noteId,row]));
        for (const draft of data.drafts) overrides[draft.noteId] = draft.operation;
        controls.hidden = false; updateControls();
        const result = await renderer.render({score:edition.score,card,overrides,selectedNoteId:selected});
        if (!stale() && result.outcome !== 'superseded') input.onDisplay?.(result.outcome === 'rendered');
        if (!stale() && result.outcome === 'error') { controls.hidden = true; status.textContent = 'Score rendering failed. Reload fingerings to retry.'; }
      };
      // open() emits not_loaded while constructing its new scope: only subscribe
      // after that initial read, so the loading event cannot destroy the renderer.
      let opened = false;
      // Cached pre-visit hosts still use their active-Assignment read.
      const visit = input.piece.instructionId && visitContext ? visitContext() : {};
      if (input.piece.instructionId && visitContext && !visit.visitToken) throw Error('Practice visit ended.');
      view = browserData.createFingerings({...visit,onChange:data => { if (opened) void render(data); }});
      const result = await view.open({assignmentId:input.piece.assignmentId,index:edition.score.index,
        visibleNoteIds:[...card.currentNoteIds,...card.previewNoteIds],
        measureIds:[card.currentMeasureId,...(card.previewMeasureId ? [card.previewMeasureId] : [])]});
      if (stale()) return;
      if (result.outcome === 'fingering_access_denied') { await render(result); reload.disabled = false; return; }
      if (result.outcome !== 'fingerings') throw Error('Latest fingerings could not be loaded.');
      opened = true; await render(result);
    } catch (error) {
      if (stale()) return;
      input.onDisplay?.(false); renderer?.destroy(); controls.hidden = true;
      status.textContent = 'Latest fingerings unavailable. Personalized notation is not shown. Reconnect and reload.';
    }
    if (!stale()) reload.disabled = false;
  }
  // Move only status and reload. The score and editing controls stay inert.
  function placeNotice(overlay) {
    const target = active && overlay ? overlay : panel;
    if (footer.parentNode === target) return;
    target.append(footer);
    if (snapshot?.drafts?.length) updateControls();
  }
  return { placeNotice, supports: piece => notationPilot.student && (piece.id === 'bach-bwv-779-invention-no-8'
    || (['chopin-op28-no4-prelude','burgmuller-op-100-no-2-arabesque'].includes(piece.id) && ['left','right'].includes(piece.hands))), show, clear:() => { reset(true); placeNotice(null); } };
}
