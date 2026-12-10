// Shared public-content host. Only the Student wrapper knows Auth or visibility.
export function mountEarTrainingEntry({ origin, home, pieceList, enabled = true, beforeOpen = () => true }) {
  if (!['public', 'student'].includes(origin)) throw new TypeError('Invalid launch origin');
  const document = home.ownerDocument, window = document.defaultView, route = `#ear-training/${origin}`;
  const root = document.createElement('main'); root.id = 'ear-training'; root.hidden = true;
  root.className = 'screen'; home.after(root);
  const tile = document.createElement('button'); tile.type = 'button'; tile.className = 'piece-btn';
  tile.dataset.earTraining = ''; tile.textContent = 'Ear Training';
  const tileHost = document.createElement('div'); tileHost.className = 'piece-list'; pieceList.after(tileHost);
  let disposed = false, generation = 0, current = null, loadFlow = null;
  function navigate(hash) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search + hash);
    // Invalidate other in-page routes, including pending Warm Up opens.
    window.dispatchEvent(new window.HashChangeEvent('hashchange'));
  }
  function clear() {
    generation++; tile.disabled = false; current?.dispose(); current = null; loadFlow = null;
    if (!root.hidden) home.hidden = false;
    root.hidden = true; root.replaceChildren();
  }
  function close() {
    if (disposed) return;
    clear();
    if (window.location.hash.startsWith('#ear-training')) navigate('');
  }
  function goHome() { close(); if (enabled) tile.focus(); }
  function unavailable() {
    root.innerHTML = '<p role="status">Ear Training is unavailable right now. Return Home and try again.</p><button type="button">Home</button>';
    root.querySelector('button').onclick = goHome;
  }
  function mountLoadedFlow() {
    if (disposed || root.hidden || !enabled || !loadFlow || current || window.location.hash !== route) return;
    try { current = loadFlow({ root, origin, onHome: goHome }); }
    catch { unavailable(); }
  }
  async function render() {
    if (disposed) return;
    clear();
    if (window.location.hash !== route || !enabled) {
      if (window.location.hash.startsWith('#ear-training')) navigate('');
      return;
    }
    const request = generation;
    tile.disabled = true;
    let allowed = false;
    try { allowed = await beforeOpen(); } catch { /* Fail closed. */ }
    if (disposed || request !== generation) return;
    tile.disabled = false;
    if (window.location.hash !== route) return;
    if (!allowed || !enabled) { close(); return; }
    root.hidden = false; home.hidden = true;
    root.innerHTML = '<p role="status">Loading Ear Training…</p><button type="button">Home</button>';
    root.querySelector('button').onclick = goHome;
    try {
      for (const path of ['../notation/score-renderer.css', 'notation-editor.css', 'exercise-flow.css']) {
        const href = new URL(path, import.meta.url).href;
        if (!Array.from(document.querySelectorAll('link[rel="stylesheet"]')).some(link => link.href === href)) {
          const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = href; document.head.append(link);
        }
      }
      const { createEarTrainingFlow } = await import('./flow.js');
      if (disposed || request !== generation || window.location.hash !== route) return;
      loadFlow = createEarTrainingFlow; mountLoadedFlow();
    } catch {
      if (disposed || request !== generation) return;
      unavailable();
    }
  }
  function setEnabled(value) {
    enabled = value === true;
    if (enabled) { tileHost.append(tile); mountLoadedFlow(); } else tile.remove();
  }
  tile.onclick = () => { if (!disposed) navigate(route); };
  window.addEventListener('hashchange', render);
  setEnabled(enabled); if (enabled) void render();
  return Object.freeze({ setEnabled, close, openRoute: () => { if (!disposed) void render(); }, isOpen: () => !root.hidden,
    dispose() {
      if (disposed) return;
      clear(); disposed = true; window.removeEventListener('hashchange', render); tileHost.remove(); root.remove();
    } });
}
