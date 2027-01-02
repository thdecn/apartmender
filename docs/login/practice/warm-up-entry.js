import { invalidateActivity } from '../student-visibility-setting.js?actorChange=1';
import { mountWarmUpEntry } from "../../warm-up/entry.js";

// Student policy wraps the shared public-content flow, never a Practice recorder.
export function mountStudentWarmUp({ browserData, actorId, home, pieceList, canOpen, onAccessLost }) {
  const document = home.ownerDocument, window = document.defaultView;
  let entry = null, disposed = false, generation = 0, pending = null;
  const status = document.createElement("p");
  status.className = "piece-status";
  status.setAttribute("role", "status");
  pieceList.after(status);
  const view = browserData.createWarmUpSetting?.({ expectedActorId: actorId,
    onInvalidated: invalidateActivity(() => disposed, dispose, onAccessLost) });

  function refresh() {
    if (disposed) return Promise.resolve(false);
    if (!pending) {
      const tracked = update().finally(() => { if (pending === tracked) pending = null; });
      pending = tracked;
    }
    return pending;
  }
  async function update() {
    const request = ++generation;
    entry?.setEnabled(false);
    let result;
    try { result = await view?.read(); } catch { /* Unavailable hides the tile. */ }
    if (disposed || request !== generation) return false;
    const enabled = result?.outcome === "warm_up_setting_loaded" && result.enabled === true;
    status.textContent = !result || ["warm_up_setting_invalid", "warm_up_setting_unavailable"].includes(result.outcome)
      ? "Warm Up is unavailable right now." : "";
    if (!entry) {
      entry = mountWarmUpEntry({ origin: "student", home, pieceList, enabled,
        beforeOpen: async () => {
          if (!canOpen()) return false;
          const allowed = await refresh();
          return allowed && canOpen();
        } });
    } else entry.setEnabled(enabled);
    if (["warm_up_access_denied", "unauthenticated"].includes(result?.outcome)) {
      entry.close();
      onAccessLost(result.outcome === "unauthenticated" ? "unauthenticated" : "account_denied");
    }
    return enabled;
  }
  const visible = () => { if (document.visibilityState === "visible") void refresh(); };
  const online = () => { void refresh(); };
  const offline = () => { generation++; pending = null; entry?.setEnabled(false); };
  document.addEventListener("visibilitychange", visible);
  window.addEventListener("online", online);
  window.addEventListener("offline", offline);
  void refresh();
  function dispose() {
    if (disposed) return;
    disposed = true; generation++;
    view?.destroy(); entry?.close(); entry?.dispose(); status.remove();
    document.removeEventListener("visibilitychange", visible);
    window.removeEventListener("online", online);
    window.removeEventListener("offline", offline);
  }
  return Object.freeze({ dispose });
}
