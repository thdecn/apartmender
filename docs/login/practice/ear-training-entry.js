import { invalidateActivity } from '../student-visibility-setting.js?actorChange=1';
import { mountEarTrainingEntry } from '../../ear-training/entry.js';

export function mountStudentEarTraining({ browserData, actorId, home, pieceList, canOpen, onAccessLost }) {
  const document = home.ownerDocument, window = document.defaultView;
  let disposed = false, generation = 0, pending = null;
  const status = document.createElement('p'); status.className = 'piece-status'; status.setAttribute('role', 'status');
  pieceList.after(status);
  const view = browserData.createEarTrainingSetting?.({ expectedActorId: actorId,
    onInvalidated: invalidateActivity(() => disposed, dispose, onAccessLost) });
  const entry = mountEarTrainingEntry({ origin: 'student', home, pieceList, enabled: false,
    beforeOpen: async () => canOpen() && await refresh() && canOpen() });
  function refresh() {
    if (disposed) return Promise.resolve(false);
    if (!pending) {
      const tracked = update().finally(() => { if (pending === tracked) pending = null; }); pending = tracked;
    }
    return pending;
  }
  async function update() {
    const request = ++generation; entry.setEnabled(false);
    let result;
    try { result = await view?.read(); } catch { /* Unavailable hides entry. */ }
    if (disposed || request !== generation) return false;
    const enabled = result?.outcome === 'ear_training_setting_loaded' && result.enabled === true;
    entry.setEnabled(enabled);
    status.textContent = !result || ['ear_training_setting_invalid', 'ear_training_setting_unavailable'].includes(result.outcome)
      ? 'Ear Training is unavailable right now.' : '';
    if (!enabled) entry.close();
    if (['ear_training_access_denied', 'unauthenticated'].includes(result?.outcome)) {
      onAccessLost(result.outcome === 'unauthenticated' ? 'unauthenticated' : 'account_denied');
    }
    return enabled;
  }
  const visible = () => { if (document.visibilityState === 'visible') void refresh(); };
  const online = () => { void refresh(); };
  const offline = () => { generation++; pending = null; entry.setEnabled(false); entry.close(); };
  document.addEventListener('visibilitychange', visible); window.addEventListener('online', online); window.addEventListener('offline', offline);
  void refresh().then(enabled => { if (enabled && !disposed) entry.openRoute(); });
  function dispose() {
    if (disposed) return;
    disposed = true; generation++; view?.destroy(); entry.close(); entry.dispose(); status.remove();
    document.removeEventListener('visibilitychange', visible); window.removeEventListener('online', online); window.removeEventListener('offline', offline);
  }
  return Object.freeze({ dispose, isOpen: entry.isOpen });
}
