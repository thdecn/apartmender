import { availableLocks } from '../clock-lock.js';
import { loadAssignedCatalog } from "../../assigned-catalog.js?material=1";
import { verifyPeerDenial, watchPracticeTabs, notifyPracticeTabs, blocksPracticeTabs, revokesPractice, clearRevokedPractice } from '../revocation.js?material=1&recall=1';
import { browserData } from "../../supabase.js?auth=operator-onboarding-v1&passages=1&visits=1&coordination=1";
import { createSessionJournal } from "../session-journal.js";
import { createSessionRecorder, scopedPartition } from "../session-recorder.js?coordination=1&passages=1&visits=1&handoff=1&recovery=1";
import { createUploadStatus } from "../upload-status.js";
import { createSessionMarkerOwnership } from "../session-ownership.js?handoff=1";
import { buildWeeklySummary } from "../weekly-summary-model.js";
import { safeLocalStorage, summarySnapshot } from "../weekly-summary-cache.js";

const heading = document.querySelector("#summary-heading");
const status = document.querySelector("#summary-status");
const updated = document.querySelector("#last-updated");
const content = document.querySelector("#summary-content");
const currentTable = document.querySelector("#current-table");
const historicalSection = document.querySelector("#historical-section");
const historicalTable = document.querySelector("#historical-table");
const empty = document.querySelector("#empty-week");
const uploadStatus = document.querySelector("#upload-status");
const retryUpload = document.querySelector("#retry-upload");
const retrySummary = document.querySelector("#retry-summary");

void initialize();

async function initialize() {
  const identity = await browserData.sessionIdentity();
  if (identity.outcome === "auth_unavailable") {
    status.textContent = "Could not check your session. Please reconnect or try again.";
    retrySummary.hidden = false;
    const retryListeners = new AbortController();
    const retry = () => {
      retryListeners.abort();
      retrySummary.hidden = true;
      status.textContent = "Checking your session…";
      void initialize();
    };
    window.addEventListener("online", retry, { signal: retryListeners.signal });
    retrySummary.addEventListener("click", retry, { signal: retryListeners.signal });
    return;
  }
  if (identity.outcome === "password_completion_required") {
    window.location.replace(new URL("../../", import.meta.url).href);
    return;
  }
  if (identity.outcome !== "authenticated") {
    status.textContent = "Sign in as a Student to view your Weekly Summary.";
    return;
  }
  const userId = identity.userId;
  const storage = safeLocalStorage();
  let snapshot = summarySnapshot(storage, userId);
  let catalog = [];
  let requestNumber = 0;
  let accessBlocked = false;
  let authorizedOnline = false;
  const journal = createSessionJournal(window.indexedDB);
  const locks = await availableLocks();
  const partitions = [userId, scopedPartition(userId)];
  const uploads = createUploadStatus();
  // Use the same access block as a denied summary read. A peer notice
  // alone never authorizes deleting a queue.
  let channel;
  try {
    channel = new BroadcastChannel('apartmender-practice-access:' + userId);
  } catch { /* Storage events can still deliver a definitive rejection. */ }
  watchPracticeTabs(channel,userId,notice=>{
    if (blocksPracticeTabs(notice?.status)) denyAccess();
    if (notice?.status === 'account_denied' && Number.isSafeInteger(notice.revokedThrough)) {
      void verifyPeerDenial(userId, notice.revokedThrough, recorders, browserData);
    }
  });
  const recorders = partitions.map(partitionKey => createSessionRecorder({ userId, partitionKey, journal,
    ownership: createSessionMarkerOwnership(locks, userId),
    syncWhenAnotherTabActive: true,
    submit: (event) => authorizedOnline && navigator.onLine
      ? browserData.ingestPractice(event, userId) : Promise.resolve({ outcome: "retry" }),
    onStatus: (state, generation) => {
      notifyPracticeTabs(channel, userId, state, generation);
      if (revokesPractice(state)) {
        denyAccess();
        void clearRevokedPractice(userId, generation, recorders, browserData);
        return;
      }
      if (accessBlocked) return;
      if (state === "password_completion_required") {
        denyAccess();
        window.location.replace(new URL("../../", import.meta.url).href);
        return;
      }
      if (blocksPracticeTabs(state) || state === "unauthenticated" || state === "identity_changed") {
        denyAccess();
        return;
      }
      uploads.update(partitionKey, state);
      if (state === "synced") void refreshSummary();
      void showQueue();
    },
  }));

  async function syncQueues() {
    for (const recorder of recorders) if (!accessBlocked) await recorder.sync();
  }

  function clearSummaryView() {
    requestNumber += 1;
    snapshot = null;
    authorizedOnline = false;
    heading.textContent = "Weekly Summary";
    content.hidden = true;
    updated.textContent = "";
    retrySummary.hidden = true;
  }

  function denyAccess() {
    accessBlocked = true;
    clearSummaryView();
    summarySnapshot(storage, userId, null);
    uploadStatus.textContent = "";
    retryUpload.hidden = true;
    status.textContent = "This account cannot view a Student Weekly Summary.";
  }

  function showSnapshot() {
    if (!snapshot || accessBlocked) return;
    const view = buildWeeklySummary(snapshot, catalog);
    heading.textContent = view.heading;
    updated.textContent = `Last updated ${view.lastUpdated}`;
    renderTable(currentTable, view.current, view.days, "current", view.total);
    historicalSection.hidden = view.historical.length === 0;
    if (view.historical.length) renderTable(historicalTable, view.historical, view.days, "historical");
    empty.textContent = view.empty;
    content.hidden = false;
  }

  async function refreshSummary() {
    if (accessBlocked) return;
    const request = ++requestNumber;
    if (!navigator.onLine) {
      authorizedOnline = false;
      status.textContent = snapshot ? "Offline. Showing your saved summary." :
        "Connect to view your Weekly Summary.";
      retrySummary.hidden = true;
      return;
    }
    status.textContent = snapshot ? "Refreshing summary…" : "Loading summary…";
    const auth = await browserData.validateCurrentUser();
    if (auth.outcome === "password_completion_required") {
      denyAccess();
      window.location.replace(new URL("../../", import.meta.url).href);
      return;
    }
    if (request !== requestNumber || accessBlocked) return;
    if (auth.outcome === "unauthenticated" ||
      (auth.outcome === "authenticated" && auth.userId !== userId)) {
      denyAccess();
      return;
    }
    if (auth.outcome !== "authenticated") {
      authorizedOnline = false;
      status.textContent = snapshot ? "Could not refresh. Showing your saved summary." :
        "Could not load your summary. Please reconnect.";
      retrySummary.hidden = false;
      return;
    }
    authorizedOnline = true;
    const result = await browserData.readWeeklySummary();
    if (request !== requestNumber || accessBlocked) return;
    notifyPracticeTabs(channel, userId, result.outcome);
    if (["account_denied", "unauthenticated"].includes(result.outcome)) {
      denyAccess();
    } else if (result.outcome === "summary_loaded") {
      snapshot = result.summary;
      summarySnapshot(storage, userId, snapshot);
      showSnapshot();
      status.textContent = "";
      retrySummary.hidden = true;
    } else {
      status.textContent = snapshot ? "Could not refresh. Showing your saved summary." :
        "Could not load your summary. Please reconnect.";
      retrySummary.hidden = false;
    }
  }

  async function showQueue(state = "") {
    if (accessBlocked) return;
    try {
      const buckets = await Promise.all(partitions.map(key => journal.read(key)));
      const entries = buckets.flatMap(bucket => Object.values(bucket.queue));
      if (accessBlocked) return;
      const pending = entries.some((item) => item.state === "pending");
      const rejected = entries.some((item) => item.state === "rejected");
      const retryable = pending && navigator.onLine && (state === "retry" || uploads.current() === "retry");
      uploadStatus.textContent = retryable
        ? "Not synced—retry" :
        pending && uploads.isSyncing() ? "Practice still syncing" :
          pending ? "Waiting to sync" : rejected ? "A Practice Session was rejected." : "";
      retryUpload.hidden = !retryable;
    } catch {
      uploadStatus.textContent = "Practice storage is unavailable.";
    }
  }

  showSnapshot();
  if (snapshot) status.textContent = "Showing your saved summary.";
  catalog = await loadAssignedCatalog({material:true}) ?? [];
  showSnapshot();
  await refreshSummary();
  await showQueue();
  if (!accessBlocked) {
    try { for (const recorder of recorders) if (!accessBlocked) await recorder.recover(); } catch { await showQueue("retry"); }
  }
  window.addEventListener("online", () => {
    void (async () => {
      await refreshSummary();
      if (!accessBlocked) {
        try { await syncQueues(); } catch { await showQueue("retry"); }
      }
    })();
  });
  window.addEventListener("offline", () => { void refreshSummary(); void showQueue(); });
  retryUpload.addEventListener("click", () => {
    void syncQueues().catch(() => showQueue("retry"));
  });
  retrySummary.addEventListener("click", () => { void refreshSummary(); });
  async function recheckIdentity() {
    if (accessBlocked) return;
    const identityNow = await browserData.sessionIdentity();
    if (identityNow.outcome === "unauthenticated" ||
      (identityNow.outcome === "authenticated" && identityNow.userId !== userId)) {
      denyAccess();
    } else {
      void refreshSummary();
    }
  }
  window.addEventListener("pageshow", () => { void recheckIdentity(); });
  window.addEventListener("focus", () => { void recheckIdentity(); });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void recheckIdentity();
  });
  window.addEventListener("storage", (event) => {
    if (event.key === `apartmender-weekly-summary-v1:${userId}` && event.newValue === null) {
      // Another tab cleared the shared snapshot. Its sessionStorage Auth state
      // does not decide whether this tab's still-active session may read again.
      clearSummaryView();
      status.textContent = "Checking your Weekly Summary…";
      void recheckIdentity();
    } else if (event.key === "apartmender-auth-session") {
      void recheckIdentity();
    }
  });
}

function renderTable(target, pieces, days, section, weekTotal = "") {
  const table = document.createElement("table");
  table.className = "summary-table";
  table.setAttribute("aria-label", section === "current" ? "Current Pieces" : "Other Pieces practiced this week");
  const head = table.createTHead().insertRow();
  appendCell(head, "Day", "th");
  for (const piece of pieces) {
    const cell = appendCell(head, piece.title, "th");
    cell.scope = "col";
    if (section === "historical") {
      const label = document.createElement("small");
      label.textContent = "No longer assigned";
      cell.append(label);
    }
  }
  if (section === "current") appendCell(head, "Total", "th").scope = "col";
  const body = table.createTBody();
  for (const day of days) {
    const row = body.insertRow();
    if (day.future) row.className = "summary-future";
    const dayCell = appendCell(row, day.weekday, "th");
    dayCell.scope = "row";
    for (const note of [day.from, day.until]) {
      if (!note) continue;
      const small = document.createElement("small");
      small.textContent = note;
      dayCell.append(small);
    }
    for (const value of day[section]) appendCell(row, value, "td");
    if (section === "current") appendCell(row, day.total, "td");
  }
  const foot = table.createTFoot().insertRow();
  appendCell(foot, "Week total", "th").scope = "row";
  for (const piece of pieces) appendCell(foot, piece.total, "td");
  // The overall exact total is formatted independently from the Piece totals.
  if (section === "current") appendCell(foot, weekTotal, "td");
  target.replaceChildren(table);
}

function appendCell(row, value, tag) {
  const cell = document.createElement(tag);
  cell.textContent = value;
  row.append(cell);
  return cell;
}
