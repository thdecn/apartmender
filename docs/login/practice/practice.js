import { availableLocks } from './clock-lock.js';
import { loadAssignedCatalog } from "../assigned-catalog.js?material=1";
import { verifiedGeneration } from './coordination/store.js';
import { clearMaterial, retryMaterialWrites } from "./material-storage.js";
import { durableCleanupRecorders, peerDenial, studentRevocation, notifyCutoff, watchPracticeTabs, notifyPracticeTabs, blocksPracticeTabs, revokesPractice } from './revocation.js?material=1&recall=1';
import { attemptJournal, hasMemoryAttempts } from './coordination/attempts.js?recall=1';
import { materialVisit } from './material.js?sharedIdentity=1';
import { mountRecall } from './green-recall.js';
import { manualRetryUnavailable } from "../../practice-pause.js";
import { coordinationVisit } from './coordination/visit.js?handoff=1&recovery=1&recall=1';
import { browserData } from "../supabase.js?auth=operator-onboarding-v1&passages=1&visits=1&coordination=1&actorChange=1";
import { mountPractice } from "../../practice-host.js?passages=1&focus=1&coordination=2&material=1&handoff=1&recovery=1&recall=1";
import { buildAssignmentHome, studentComments } from "./student-home.js?passages=1&visits=1&focus=1&coordination=2&material=1";
import { createSessionJournal, createMemorySessionJournal } from "./session-journal.js?coordination=1&handoff=1&recovery=1";
import { createSessionRecorder, scopedPartition } from "./session-recorder.js?coordination=1&passages=1&visits=1&handoff=1&recovery=1";
import { createUploadStatus } from "./upload-status.js";
import { MarkerLocksUnavailable, createExclusiveSessionOwnership, createSessionMarkerOwnership } from "./session-ownership.js?handoff=1";
import { foregroundTiming } from "./foreground-timing.js";
import { createPracticeStart, practiceAccessLost, readUntilCancelled, stillAssigned } from "./practice-start.js?passages=1&coordination=1";
import { safeLocalStorage, summarySnapshot } from "./weekly-summary-cache.js";
import { createFingeringCard } from './fingering-card.js?passages=1&visits=1&handoff=1&recovery=1';
import { notationPilot, legacyFingeringNotice } from '../notation-pilot.js';
import { mountStudentEarTraining } from "./ear-training-entry.js?actorChange=1";
import { mountStudentWarmUp } from "./warm-up-entry.js?actorChange=1";

const display = document.querySelector("#name-display");
const commentsSection = document.querySelector("#comments-section");
const commentsList = document.querySelector("#comments-list");
const piecesSection = document.querySelector("#pieces-section");
const pieceList = document.querySelector("#piece-list");
const pieceStatus = document.querySelector("#piece-status");
const syncStatus = document.querySelector("#sync-status");
const uploadMessage = document.createTextNode("");
const activityMessage = document.createTextNode("");
syncStatus.append(uploadMessage, " ", activityMessage);
const retrySync = document.querySelector("#retry-sync");
const modePicker = document.querySelector("#student-practice-mode");
const summaryLink = document.querySelector("#weekly-summary-link");
const logout = document.querySelector("#logout");

initialize();

async function initialize() {
  let leaving = false;
  let recorder, legacyRecorder, scopedRecorder;
  const recorders = [];
  let accessBlocked = false;
  let practiceHost;
  let currentUserId = null;
  let warmUp, earTraining, sheetController, slotCheck, attempts;
  let recall, materialOpen = false, recallEligible = false;
  let visitToken;
  let pageDeparted = false, restoreAttempt = 0;
  let visitOpening = false;
  let previousVisitStart = Promise.resolve();
  let requiresRestoreCheck = false, idleHome = false;
  let retryAction = refreshHome;
  const recovery = {
    phase:'idle',
    get active() { return this.phase !== 'idle'; },
    canSaveOnDeparture(persisted) {
      // A cached page can wait for assignments. On a real unload the last
      // verified local identity is our final chance to save to its own journal.
      return this.phase === 'verified' || (!persisted && this.phase === 'local');
    },
    begin() { this.phase = 'checking'; },
    savePending() { if (recall?.hasPending()) recall.saveBeforeDeparture(); },
    confirmLocal() {
      if (this.phase !== 'verified') this.phase = 'local';
      this.savePending();
    },
    confirmAccess() {
      this.phase = 'verified';
      this.savePending();
    },
    clear() { this.phase = 'idle'; },
  };
  const recheckAssignmentsButton = document.createElement("button");
  recheckAssignmentsButton.className = "text-btn";
  recheckAssignmentsButton.textContent = "Recheck assignments";
  function setRecheck(needed, action = refreshHome) {
    retryAction = needed ? action : refreshHome;
    if (needed) piecesSection.before(recheckAssignmentsButton);
    else recheckAssignmentsButton.remove();
  }
  // A masked page waits for password setup. A live page hands off to Login.
  async function checkIdentity(stale, {masked = false} = {}) {
    const session = await browserData.sessionIdentity();
    const status = session.outcome === 'authenticated' && session.userId !== currentUserId
      ? 'identity_changed' : session.outcome;
    if (stale()) {
      retireChangedActor(status);
      return 'blocked';
    }
    if (status === 'authenticated') return 'verified';
    if (status !== 'auth_unavailable' && recoveringReceipt()) recovery.begin();
    if (status === 'auth_unavailable' || (masked && status === 'password_completion_required')) return 'retry';
    if (!accessBlocked || status === 'identity_changed') onRecorderStatus(status, {origin:masked ? "restore" : "local"});
    return 'blocked';
  }
  const recoveringReceipt = () => (pageDeparted || recovery.active) && recall?.hasPending();
  const deferDepartureSave = persisted => recoveringReceipt() && !recovery.canSaveOnDeparture(persisted);
  // An Auth notification can also mean same-Student password recovery.
  // Only a different authenticated ID establishes that the Student changed.
  function onActivityAccessLost(status, reason) {
    if (recoveringReceipt()) recovery.begin();
    if (status === 'identity_changed' && !reason?.actorChanged && recoveringReceipt()) {
      onRecorderStatus('unauthenticated',{origin:'restore'});
    } else onRecorderStatus(status);
  }
  function retryHome() {
    void retryAction();
  }
  recheckAssignmentsButton.onclick = retryHome;
  const canContinue = () => !leaving && !accessBlocked && !pageDeparted;
  const fingeringCard = createFingeringCard({ browserData, visitContext: () => ({visitToken, expectedActorId:currentUserId}) });
  function closeVisit() {
    const token = visitToken;
    visitToken = undefined;
    if (token) void browserData.closeFingeringVisit(token, currentUserId);
  }
  window.addEventListener("pagehide", event => {
    restoreAttempt++;
    retryAction = refreshHome;
    // A second departure while verification is pending must not flush the
    // retained receipt or let the first restore reveal this page later.
    const deferReceipt = deferDepartureSave(event.persisted);
    if (recovery.active) recovery.begin();
    if (pageDeparted) {
      if (!deferReceipt && recall?.hasPending()) recall.saveBeforeDeparture();
      return;
    }
    pageDeparted = true;
    if (!accessBlocked) retryMaterialWrites(currentUserId);
    const visiting = visitToken || visitOpening || sheetController || (practiceHost && !practiceHost.isHome());
    idleHome = Boolean(recall && !visiting);
    requiresRestoreCheck = idleHome || Boolean(visiting);
    // Abort freezes the Orange clock and can earn a final receipt.
    sheetController?.abort();
    if (deferReceipt) recall.configure(false);
    else if (requiresRestoreCheck) recall?.depart();
    slotCheck?.abort();
    if (visitToken) fingeringCard.clear();
    closeVisit();
  });
  let journal;
  const timeUnsaved = () => journal?.hasPending?.() ?? false;
  const hasVolatileWork = () => retryMaterialWrites(currentUserId) || timeUnsaved() || hasMemoryAttempts(currentUserId) || recall?.hasPending();
  function confirmDeparture() {
    const recallSaved = deferDepartureSave() || recall?.saveBeforeDeparture() !== false;
    return (!hasVolatileWork() && recallSaved) || window.confirm('Leave this page and discard unsaved practice?');
  }
  summaryLink.addEventListener('click', event => {
    if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !confirmDeparture()) event.preventDefault();
  });
  function leaveOrWarn(destination) {
    if (!hasVolatileWork()) {
      window.location.replace(destination);
      return;
    }
    const proceed = document.createElement('a');
    proceed.className = 'text-btn';
    proceed.href = destination;
    proceed.textContent = 'Discard unsaved progress and continue';
    logout.before(proceed);
  }
  window.addEventListener("pageshow", async event => {
    if (!event.persisted || !requiresRestoreCheck) {
      pageDeparted = false;
      return;
    }
    // A memory-only open marker isn't queued yet. End the visit before
    // deciding whether a reload would discard work. Keep uploads enabled.
    const activityOpen = idleHome && independentActivity();
    maskPractice(activityOpen);
    display.hidden = commentsSection.hidden = piecesSection.hidden = true;
    modePicker.hidden = summaryLink.hidden = true;
    piecesSection.before(retrySync);
    await restoreCachedPractice();
  });
  async function restoreCachedPractice() {
    const attempt = ++restoreAttempt;
    const superseded = () => attempt !== restoreAttempt || leaving;
    const stale = () => superseded() || (accessBlocked && !recall?.hasPending());
    if (stale()) return;
    if (recall?.hasPending()) {
      if (!recovery.active) recovery.begin();
      setRecheck(true, restoreCachedPractice);
    }
    // Close the interrupted timer even if checking the login stalls.
    if (!idleHome) {
      await finishActiveVisit();
      if (stale()) return;
    }
    if (idleHome || recall?.hasPending()) {
      const result = await checkIdentity(stale,{masked:true});
      if (stale()) return;
      if (result !== 'verified') {
        setRecheck(result === 'retry' || Boolean(recall?.hasPending()), restoreCachedPractice);
        return;
      }
      if (accessBlocked) {
        // Recovery can also invalidate the activity subscriptions. Never
        // reopen that page. Retry only the original receipt after verification.
        const result = await browserData.readPracticeGeneration(currentUserId);
        if (result.outcome === 'generation_loaded') verifyReceiptGeneration(result.credentialGeneration, !stale());
        if (superseded()) return retireChangedActor(result.outcome);
        if (result.outcome === 'identity_changed') return onRecorderStatus(result.outcome,{origin:'restore'});
        if (practiceAccessLost(result.outcome)) recovery.begin();
        setRecheck(Boolean(recall?.hasPending()), restoreCachedPractice);
        return;
      }
      // A suspended recall may have kept a receipt in memory through pagehide.
      // Only retry it for the same Student, even when no prompt will open.
      recovery.confirmLocal();
    }
    if (idleHome) {
      pageDeparted = false;
      restoreVerifiedHome();
      recall.configure(recallEligible);
      void refreshHome({justVerified:true});
      return;
    }
    if (accessBlocked) return;
    if (!hasVolatileWork() && !journal.hasRejected?.()) return window.location.reload();

    // Preserve this page while uploads or ratings need it. Only a fresh
    // identity-scoped assignment read can reveal the existing Home again.
    pageDeparted = false;
    coordinationAvailable = false;
    pendingProgress();
    if (!recovery.active) recovery.begin();
    setRecheck(true);
    void refreshHome({justVerified:true});
  }
  if (!notationPilot.student) {
    const notice = document.createElement('p');
    notice.className = 'notation-pilot-notice'; notice.setAttribute('role', 'status');
    notice.textContent = legacyFingeringNotice;
    document.querySelector('#practice .practice-top').append(notice);
  }
  // Each sheet owns its timer until the sheet has closed. The generic host
  // has no active flow to finalize while that visit is running.
  let activeSheet;
  const finishActiveVisit = () => activeSheet ?? practiceHost?.finish();
  function blockPracticeAccess(through = 0, actorChanged = false) {
    accessBlocked = true;
    retrySync.hidden = true;
    // Auth callbacks cannot distinguish password recovery from a new actor.
    // While the page is masked, only a verified cutoff can retire a receipt.
    const verifiedCutoff = Number.isSafeInteger(through) && through >= homeGeneration;
    const retain = recoveringReceipt() && !verifiedCutoff;
    if (actorChanged) recall?.invalidate();
    else if (retain) recall.configure(false);
    else recall?.invalidate(through);
    maskPractice();
    clearStudentView();
    if (retain) {
      pageDeparted = true;
      setRecheck(true, restoreCachedPractice);
    }
  }
  function maskPractice(activityOpen = false) {
    // A failed timing write must never keep the score on screen.
    document.querySelector('#practice').hidden = true;
    document.querySelector('#rotate-hint').hidden = true;
    document.querySelector('#home').hidden = activityOpen;
    // Keep recovery guidance visible outside the hidden assignment list.
    piecesSection.before(syncStatus);
  }
  function clearStudentView() {
    recovery.clear();
    setRecheck(false);
    display.hidden = false;
    pendingProgress();
    display.textContent = "";
    commentsSection.hidden = true;
    commentsList.replaceChildren();
    pieceList.replaceChildren();
    sheetController?.abort();
    slotCheck?.abort();
    closeVisit();
    activityMessage.textContent = "";
    warmUp?.dispose();
    earTraining?.dispose();
    fingeringCard.clear();
    summarySnapshot(safeLocalStorage(), currentUserId, null);
    piecesSection.hidden = true;
    modePicker.hidden = true;
    summaryLink.hidden = true;
  }
  const invitation = await browserData.acceptInvitation({ handoffToLogin: true });
  if (invitation.outcome !== "no_invitation") {
    const login = new URL("../", practiceDirectory());
    // Login owns password setup. Preserve its session and any still-pending
    // fragment; invitation setup must be revalidated at that entrypoint.
    login.hash = location.hash;
    window.location.replace(login.href);
    return;
  }

  logout.addEventListener("click", async (event) => {
    event.preventDefault();
    if (leaving) return;
    if (!confirmDeparture()) return;
    leaving = true;
    recall?.invalidate();
    clearStudentView();
    logout.setAttribute("aria-disabled", "true");
    pieceStatus.textContent = "";
    syncStatus.textContent = "";
    retrySync.hidden = true;
    await browserData.signOut();
    window.location.assign(new URL("../", practiceDirectory()).href);
  });

  const current = await browserData.validateCurrentUser();
  if (current.outcome === "password_completion_required") {
    window.location.replace(new URL("../", practiceDirectory()).href);
    return;
  }
  currentUserId = current.outcome === "authenticated" ? current.userId : null;
  if (leaving) return;
  if (current.outcome === "unauthenticated") {
    window.location.replace(new URL("../", practiceDirectory()).href);
    return;
  }
  if (current.outcome !== "authenticated") {
    if (current.outcome === "auth_unavailable") {
      const identity = await browserData.sessionIdentity();
      if (identity.outcome === "authenticated") {
        currentUserId = identity.userId;
        summaryLink.hidden = false;
      }
    }
    display.textContent = messageForFailure(current.outcome);
    if (current.outcome === "auth_unavailable") retryPageWhenOnline();
    return;
  }

  let memoryOnly = false, durableUnavailable = false;
  journal = createSessionJournal(window.indexedDB);
  try {
    await journal.read(current.userId);
  } catch {
    journal = createMemorySessionJournal();
    memoryOnly = durableUnavailable = true;
  }
  const locks = await availableLocks();
  let backlogJournal = null;
  if (!memoryOnly && !locks?.request) {
    // Keep older durable events retryable, but new Open markers must stay in
    // this tab when the browser cannot coordinate shared markers.
    backlogJournal = journal;
    journal = createMemorySessionJournal();
    memoryOnly = true;
  }
  const singleTab = document.createElement('span');
  singleTab.setAttribute('role','status');
  const timing = foregroundTiming(locks, () => {
    singleTab.textContent = 'Use one practice tab. This browser may count time twice.';
    document.querySelector('#practice .practice-top').append(singleTab);
  });
  let accessChannel = null;
  let homeGeneration;
  let revokedThrough = 0;
  function invalidateProgress(through) {
    if (!Number.isSafeInteger(through) || through <= revokedThrough) return;
    revokedThrough = through;
    clearMaterial(current.userId,through);
    revocation.clearExpiredRecall(through);
    if (homeGeneration <= through) {
      // Retire pending receipts too, even if a generic denial already hid Home.
      if (accessBlocked) {
        recall?.invalidate(through);
        if (!recall?.hasPending()) setRecheck(false);
      } else onRecorderStatus('account_denied',{origin:'cutoff',cutoff:through});
    }
  }
  function observeGeneration(generation) {
    if (generation <= 1 || generation - 1 <= revokedThrough) return;
    // A verified newer credential permanently invalidates earlier generations,
    // even when the old page never uploaded a rejected event.
    const through = generation - 1;
    invalidateProgress(through);
    notifyCutoff(accessChannel,current.userId,through);
  }
  try {
    if (window.BroadcastChannel) {
      accessChannel = new window.BroadcastChannel(`apartmender-practice-access:${current.userId}`);
    }
  } catch { /* Cross-tab notices are unavailable in this browser. */ }
  // Failed initial reads put new visits in memory. Cleanup must still
  // account for both durable partitions without replaying either.
  const cleanupRecorders = durableUnavailable ? durableCleanupRecorders(current.userId) : recorders;
  const revocation = studentRevocation({student:current.userId, recorders:cleanupRecorders, browserData, hasVolatileWork});
  // A superseded response cannot reveal Home, but a confirmed actor
  // change still retires any pending completion from the previous login.
  function retireChangedActor(status) {
    if (status !== 'identity_changed') return false;
    if (recall?.hasPending()) {
      recall.invalidate();
      setRecheck(false);
    }
    return true;
  }
  function onRecorderStatus(status, {origin = 'local', generation, cutoff = 0} = {}) {
    const actorChanged = retireChangedActor(status);
    const revoked = revokesPractice(status);
    if (origin === 'local') notifyPracticeTabs(accessChannel, current.userId, status, generation);
    if (revoked) {
      blockPracticeAccess(generation);
      // Finish the active visit first. It may belong to a newer generation
      // than the rejected upload, or the peer may not know a cutoff at all.
      uploadMessage.textContent = "Practice access has changed. Sign in again.";
      void Promise.resolve(finishActiveVisit()).finally(() => {
        if (origin === 'local') return revocation.clear(generation).finally(pendingProgress);
      });
      return;
    }
    if (leaving || accessBlocked) return;
    if (status === "disabled" || status === "password_change_required") {
      blockPracticeAccess();
      void finishActiveVisit();
      uploadMessage.textContent = "Account access has changed. Please contact your teacher.";
      return;
    }
    if (status === "password_completion_required") {
      blockPracticeAccess();
      display.textContent = "";
      commentsSection.hidden = true;
      const login = new URL("../", practiceDirectory());
      login.hash = location.hash;
      void Promise.resolve(finishActiveVisit()).finally(() => leaveOrWarn(login.href));
      return;
    }
    if (practiceAccessLost(status)) {
      // A transport failure carries the event generation, not a revocation
      // cutoff. Retain the original student's receipt unless the actor changed.
      blockPracticeAccess(cutoff, actorChanged);
      void finishActiveVisit();
      uploadMessage.textContent = actorChanged ? "Account has changed. Sign in again to sync Practice." : "Sign in again to sync Practice.";
      return;
    }
    const canRetry = status === "retry" || status === "practice_not_ready";
    if (timeUnsaved()) {
      uploadMessage.textContent = "Practice time is unsaved on this device. Keep this page open until it syncs.";
      retrySync.hidden = !canRetry;
      return;
    }
    if (journal.hasRejected?.() && canRetry) {
      uploadMessage.textContent = "A Practice Session was rejected. Other Practice is waiting to sync.";
      retrySync.hidden = false;
      return;
    }
    if (status === "practice_not_ready") {
      uploadMessage.textContent = "Practice upload is not ready yet. Your session remains saved.";
      retrySync.hidden = false;
      return;
    }
    uploadMessage.textContent = {
      retry: "Practice is waiting to sync. Retry when connected.",
      rejected: "A Practice Session was rejected and will not retry. Contact your teacher.",
      synced: "",
    }[status] ?? "";
    retrySync.hidden = status !== "retry";
  }
  watchPracticeTabs(accessChannel,current.userId,notice=>{
    // A rejection blocks access even if only an older queue can be cleared.
    const cutoff = notice?.revokedThrough;
    if (peerDenial(notice)) {
      if (!accessBlocked) onRecorderStatus(notice.status,{origin:'peer',cutoff});
      void Promise.resolve(finishActiveVisit()).then(() =>
        revocation.verifyPeer(cutoff));
    }
    invalidateProgress(cutoff);
    if (!accessBlocked && blocksPracticeTabs(notice?.status)) onRecorderStatus(notice.status,{origin:'peer'});
  });
  let switchToMemory;
  try {
    const uploads = createUploadStatus();
    const queueStatus = (key, state, generation) => {
      if (accessBlocked) pendingProgress();
      onRecorderStatus(uploads.update(key, state), {generation});
    };
    function createRecorder(partitionKey) {
      // Keep v2 markers and pending events out of legacy clients' v1 bucket.
      // Both versions still share the same Student-wide ownership lock.
      const options = {userId: current.userId, partitionKey, submit: event => accessBlocked || leaving
        ? Promise.resolve({outcome:"retry"}) : browserData.ingestPractice(event, current.userId)};
      // A late downgrade can leave two journals for the same partition.
      const statusKey = Symbol(partitionKey);
      const currentRecorder = createSessionRecorder({...options, journal, onStatus:(state,generation) => queueStatus(statusKey,state,generation),
        ownership: memoryOnly ? undefined : createSessionMarkerOwnership(locks, current.userId),
        syncWhenAnotherTabActive: Boolean(accessChannel)});
      recorders.push(currentRecorder);
      if (durableUnavailable) cleanupRecorders.push(currentRecorder);
      if (backlogJournal) recorders.push(createSessionRecorder({...options, journal:backlogJournal, onStatus:(state,generation) => queueStatus("backlog:"+partitionKey,state,generation),
        ownership:createExclusiveSessionOwnership(null, current.userId)}));
      return currentRecorder;
    }
    function configureRecorders() {
      legacyRecorder = createRecorder(current.userId);
      scopedRecorder = createRecorder(scopedPartition(current.userId));
    }
    configureRecorders();
    switchToMemory = () => {
      // Existing recorders retain their durable backlog for sync.
      memoryOnly = true;
      journal = createMemorySessionJournal();
      configureRecorders();
    };
    let markerAccessLost = false;
    for (const entry of recorders) {
      try { await entry.recover({backgroundSync:true}); }
      catch (error) {
        if (!(error instanceof MarkerLocksUnavailable)) throw error;
        // Only queued events are safe to upload without a marker snapshot.
        markerAccessLost = true;
        entry.syncInBackground();
      }
      if (accessBlocked || leaving) return;
    }
    if (markerAccessLost) switchToMemory();
  } catch {
    if (!accessBlocked && !leaving) display.textContent = "Practice storage is unavailable. Reload to retry recovery.";
    return;
  }
  const readPlan = async signal => {
    const result = await browserData.readAssignments({practiceSlots:true, signal, expectedUserId:current.userId});
    retireChangedActor(result.outcome);
    return result;
  };
  const [assignmentRead, generationRead] = await Promise.all([
    readPlan(), browserData.readPracticeGeneration(current.userId),
  ]);
  if (leaving || accessBlocked) return;
  const deniedRead = [assignmentRead, generationRead].find((read) =>
    practiceAccessLost(read.outcome));
  if (deniedRead) {
    onRecorderStatus(deniedRead.outcome);
    return;
  }
  if (assignmentRead.outcome !== "assignments_loaded"
    || generationRead.outcome !== "generation_loaded") {
    summaryLink.hidden = false;
    display.textContent = "Assigned Practice is unavailable. Please reconnect later.";
    retryPageWhenOnline();
    return;
  }

  homeGeneration = generationRead.credentialGeneration;
  if (homeGeneration <= revokedThrough) return onRecorderStatus('account_denied',{origin:'cutoff',cutoff:revokedThrough});
  observeGeneration(homeGeneration);
  const result = await browserData.readStudent();
  if (leaving || accessBlocked) return;
  if (result.outcome === "unauthenticated") {
    window.location.replace(new URL("../", practiceDirectory()).href);
    return;
  }
  if (result.outcome === "student_missing") {
    blockPracticeAccess();
    display.textContent = "No Student record for this account.";
    return;
  }
  if (result.outcome !== "student_loaded") {
    display.textContent = messageForFailure(result.outcome);
    retryPageWhenOnline();
    return;
  }

  display.textContent = result.student.name?.trim() || "Hello";
  const comments = studentComments(result.student);
  commentsList.replaceChildren(...comments.map(commentNode));
  commentsSection.hidden = comments.length === 0;

  const catalog = await loadAssignedCatalog({material:true});
  if (leaving || accessBlocked) return;
  const supportsRecall = piece => piece.drill || piece.coordination;
  function independentActivity() {
    return materialOpen || earTraining?.isOpen() || document.querySelector('#warm-up')?.hidden === false;
  }
  const recallRoot = document.querySelector('#recall');
  if (recallRoot) {
    recall = mountRecall(current.userId, generationRead.credentialGeneration, recallRoot, {
      onPromptChange(active) {
        if (active) sheetController?.signal.dispatchEvent(new Event('recall'));
        void practiceHost?.timingChanged();
      },
      independentActivity: () => pageDeparted || independentActivity(),
      verifySession: () => checkIdentity(() => !canContinue()),
    });
  }
  browserData.watchPracticeIdentity(current.userId, reason => {
    onActivityAccessLost('identity_changed',reason);
  });
  let coordinationAvailable = false;
  function assignmentHome(assignments) {
    const home = buildAssignmentHome(assignments, catalog ?? []);
    if (catalog === null) {
      pieceStatus.textContent = "Pieces are unavailable right now.";
    } else if (home.pieces.length === 0 && !home.hasAssignedPiece) {
      pieceStatus.textContent = "No Pieces assigned yet.";
    } else if (home.pieces.length === 0) {
      pieceStatus.textContent = "Assigned Pieces are unavailable right now.";
    } else if (home.unavailable > 0) {
      pieceStatus.textContent = "Some assigned Pieces are unavailable.";
    } else {
      pieceStatus.textContent = "";
    }
    // Older cached shells lack the dedicated sheet. Other slots remain usable.
    const pieces = document.querySelector('#coordination') ? home.pieces : home.pieces.filter(piece => piece.sheet !== "coordination");
    coordinationAvailable = pieces.some(piece => piece.sheet === "coordination");
    recallEligible = pieces.some(supportsRecall);
    recall?.configure(recallEligible);
    pendingProgress();
    return pieces.filter(piece => piece.sheet !== "material" || document.querySelector('#material'));
  }
  attempts = attemptJournal(current.userId, generationRead.credentialGeneration);
  function pendingProgress() {
    const notice = document.querySelector('#pending-progress');
    if (!notice) return;
    if (!leaving && accessBlocked && timeUnsaved()) {
      notice.hidden = false;
      notice.textContent = 'Practice time is unsaved. Leaving this page could lose it.';
      return;
    }
    if (!leaving && !accessBlocked && retryMaterialWrites(currentUserId)) {
      notice.hidden = false;
      notice.textContent = 'New Material changes are unsaved. Keep this tab open and retry before leaving.';
      return;
    }
    notice.hidden = leaving || !attempts?.pending();
    if (notice.hidden) { notice.textContent = ''; return; }
    if (!accessBlocked && !coordinationAvailable) {
      const storage = attempts.memoryOnly() ? 'Closing this tab will lose unsaved progress.' : 'Unconfirmed progress is stored on this device.';
      notice.textContent = storage + ' Retry when Coordination & Continuity is assigned and available again.';
      return;
    }
    notice.textContent = accessBlocked
      ? 'Some changes may be unsaved. Leaving this page could lose them.'
      : 'Unconfirmed progress. Reopen Coordination & Continuity before closing this page.';
  }
  const initialPieces = assignmentHome(assignmentRead.assignments);
  let homeRead = 0;
  const canRefreshHome = () => canContinue() && practiceHost?.isHome();
  function restoreVerifiedHome() {
    if (!recovery.active) return;
    display.hidden = piecesSection.hidden = modePicker.hidden = summaryLink.hidden = false;
    commentsSection.hidden = comments.length === 0;
    // Home can be visible while a cached completion is still memory-only.
    // Keep recovery active until the verified Student's receipt is durable.
    if (recall?.hasPending()) {
      setRecheck(true);
      return;
    }
    if (!hasMemoryAttempts(currentUserId)) {
      setRecheck(false);
      recovery.clear();
    }
  }
  function applyAssignmentRead({outcome,assignments}) {
    if (practiceAccessLost(outcome)) onRecorderStatus(outcome);
    if (outcome !== "assignments_loaded") return false;
    practiceHost.updatePieces(assignmentHome(assignments));
    return true;
  }
  async function refreshHome({justVerified = false} = {}) {
    if (!canRefreshHome()) return;
    const request = ++homeRead;
    const stale = () => request !== homeRead || !canRefreshHome();
    if (!justVerified && recoveringReceipt()) {
      // Keep the last confirmed identity for a final unload while a retry
      // is pending. An access signal invalidates it independently.
      // A local receipt can be saved offline before assignments are available.
      const result = await checkIdentity(stale);
      if (stale() || result === 'blocked') return;
      if (result === 'verified') recovery.confirmLocal();
    }
    const latest = await readPlan();
    if (stale()) return;
    if (applyAssignmentRead(latest) && recovery.active) {
      // A real reload destroys memory. After verification, try storage again
      // on departure even if the last write still failed.
      recovery.confirmAccess();
      restoreVerifiedHome();
    } else if (!practiceAccessLost(latest.outcome) && recoveringReceipt()) {
      // A completed offline read cannot reveal assignments. A fresh identity
      // check can still authorize a local write for the original Student.
      const result = await checkIdentity(stale);
      if (stale() || result !== 'verified') return;
      recovery.confirmAccess();
    }
  }

  const syncAll = async () => {
    if (!accessBlocked && !leaving) await Promise.all(recorders.map(entry => entry.sync()));
  };
  window.addEventListener("online", () => {
    void syncAll().catch(() => {});
    retryHome();
  });
  retrySync.addEventListener("click", () => { void syncAll().catch(() => {}); });
  function verifyReceiptGeneration(generation, currentRead) {
    // A verified cutoff applies even after a retry supersedes this read.
    // Only the current request can authorize a write to the original journal.
    observeGeneration(generation);
    if (currentRead && recoveringReceipt() && generation === homeGeneration) recovery.confirmAccess();
  }
  const authorization = () => createPracticeStart({
    readAssignments: readPlan,
    async readGeneration(signal) {
      const result = await browserData.readPracticeGeneration(current.userId, signal);
      retireChangedActor(result.outcome);
      if (result.outcome === 'generation_loaded') {
        verifyReceiptGeneration(result.credentialGeneration, !signal?.aborted && canContinue());
      }
      return result;
    },
    initialGeneration: generationRead.credentialGeneration,
    durable: !memoryOnly,
  });
  let authorizeStart = authorization();
  async function openJournal(signal) {
    const fresh = await verifiedGeneration(browserData, current.userId, signal, onRecorderStatus);
    if (fresh === null) {
      if (!accessBlocked) pieceStatus.textContent = 'Reconnect to load progress.';
      return null;
    }
    verifyReceiptGeneration(fresh, canContinue());
    if (accessBlocked) return null;
    if (fresh !== attempts.generation) {
      attempts = attemptJournal(current.userId, fresh);
      recall?.configure(true, fresh);
    }
    return attempts;
  }
  function accessScreen(onCancel) {
    recall?.mask();
    // The score and Student Home must stay hidden until access is known.
    const screen = document.createElement('main');
    screen.className = 'screen';
    const status = document.createElement('p');
    status.setAttribute('role','status');
    status.textContent = 'Checking access. Unsaved practice may be lost if you leave this page.';
    const cancel = document.createElement('button');
    cancel.className = 'text-btn';
    cancel.textContent = 'Stop checking';
    screen.append(status,cancel);
    document.body.append(screen);
    cancel.onclick = onCancel;
    return () => {
      screen.remove();
      // Access denial and cancellation can follow immediately after dismissal.
      queueMicrotask(() => { if (canContinue()) recall?.unmask(); });
    };
  }
  const recheckPlan = signal => readUntilCancelled(signal, () => readPlan(signal));
  async function checkDeniedSlot(piece) {
    if (!canContinue()) return;
    slotCheck = new AbortController();
    const {signal} = slotCheck;
    const dismiss = accessScreen(() => slotCheck.abort());
    const plan = await recheckPlan(signal).finally(() => {
      dismiss();
      slotCheck = undefined;
    });
    if (!canContinue()) return;
    if (plan.outcome === 'assignments_loaded' &&
        !stillAssigned(plan.assignments, piece)) {
      practiceHost.updatePieces(assignmentHome(plan.assignments));
      pieceStatus.textContent = 'The assignments changed. Choose a current slot.';
    } else {
      onRecorderStatus(practiceAccessLost(plan.outcome) ? plan.outcome : 'unauthenticated');
    }
  }
  function releasePractice() {
    closeVisit();
    timing.leave(previousVisitStart);
  }
  const lifecycle = {
    watchesIdentity:true, recall, observeGeneration,
    ownsTiming: timing.owns,
    onHome: refreshHome,
    timeNotice: () => [uploadMessage.textContent, singleTab.textContent].filter(Boolean).join(' '),
    materialNotice() {
      const unsaved = !accessBlocked && retryMaterialWrites(currentUserId);
      return [this.timeNotice(), unsaved && 'New Material changes are unsaved. Keep this tab open.'].filter(Boolean).join(' ');
    },
    loadingNotice: () => hasVolatileWork() ? 'Unsaved practice. Keep this tab open.' : uploadMessage.textContent,
    accessScreen,
    onSheetHome() {
      if (recovery.active || !pieceStatus.textContent) void refreshHome();
    },
    async openSheet(piece) {
      pieceStatus.textContent = '';
      if (!canContinue()) return;
      sheetController = new AbortController();
      try {
        materialOpen = piece.sheet === 'material';
        const visit = piece.sheet === "material" ? materialVisit : coordinationVisit;
        activeSheet = visit({piece, lifecycle:this, browserData, student:current.userId,
          controller:sheetController, generation:generationRead.credentialGeneration, openJournal, onAccessLost:onRecorderStatus, checkDeniedSlot});
        await activeSheet;
      } finally {
        materialOpen = false;
        if (piece.sheet === 'material' && canContinue()) void recall?.checkForPrompt();
        activeSheet = undefined;
        sheetController = undefined;
        pendingProgress();
      }
    },
    async open(piece, signal, changed = practiceHost.timingChanged, prepare) {
      let opened = false;
      try {
        if (!canContinue()) return false;
        homeRead++;
        // Authorization may run during handoff, but mutation of the login's
        // single editing grant must wait for the previous request to settle.
        const [acquired, authority, prepared] = await Promise.all([
          timing.enter(async owns => {
            if (owns && supportsRecall(piece)) recall?.reconcile();
            await changed(owns);
            if (!owns) await previousVisitStart;
          }, signal),
          authorizeStart(piece, signal).then(result => {
            // Access denial supersedes both preparation and clock ownership.
            if (!signal.aborted && practiceAccessLost(result.outcome)) {
              onRecorderStatus(result.outcome);
              pieceStatus.textContent = "Account access has changed. Please sign in again.";
            }
            return result;
          }),
          prepare?.(),
        ]);
        if (prepared === false || signal.aborted || !canContinue()) return false;
        if (!acquired || !timing.owns()) {
          pieceStatus.textContent = "Practice timing unavailable. Return to this tab and reopen the Piece.";
          return false;
        }
        try {
          opened = await lifecycle.openVisit(piece, signal, authority);
        } catch (error) {
          // A denied marker API is distinct from a busy cached client.
          // Revalidate online before opening without a durable journal.
          if (!(error instanceof MarkerLocksUnavailable) || memoryOnly) throw error;
          const interrupted = () => signal.aborted || !canContinue() || !timing.owns();
          if (interrupted()) return false;
          switchToMemory();
          authorizeStart = authorization();
          const fresh = await authorizeStart(piece, signal);
          if (practiceAccessLost(fresh.outcome)) onRecorderStatus(fresh.outcome);
          if (interrupted()) return false;
          opened = await lifecycle.openVisit(piece, signal, fresh);
        }
        if (opened && !timing.owns()) {
          opened = false;
          await lifecycle.cancel();
        }
        return opened;
      } finally {
        if (!opened) timing.leave(previousVisitStart);
      }
    },
    openVisit: async (piece, signal, authority) => {
      if (authority.outcome === "archived") {
        // Archived is returned only after a fresh actor-scoped assignment read.
        if (recoveringReceipt()) recovery.confirmAccess();
        practiceHost.updatePieces(assignmentHome(authority.assignments));
        pieceStatus.textContent = piece.instructionId ? "The assignments changed. Choose a current slot." : "This Piece is no longer assigned.";
        return false;
      }
      if (authority.outcome !== "ready") {
        pieceStatus.textContent = memoryOnly
          ? "Connect to start Practice on this device."
          : "Assigned Practice is unavailable. Please reconnect later.";
        return false;
      }
      if (accessBlocked) return false;
      if (piece.instructionId && piece.hands !== "together" && !fingeringCard.supports(piece)) {
        pieceStatus.textContent = "The assigned hand is unavailable in this edition.";
        return false;
      }
      if (piece.sheet === "material" && generationRead.credentialGeneration !== authority.credentialGeneration) {
        pieceStatus.textContent = 'Practice access changed. Reload this page.';
        return false;
      }
      if (piece.sheet === "coordination" && attempts.discardIfObsolete(authority.credentialGeneration)) return false;
      if (supportsRecall(piece)) {
        recall?.configure(true, authority.credentialGeneration);
        if (recall?.active()) return false;
      }
      recorder = piece.instructionId ? scopedRecorder : legacyRecorder;
      let entryFailure;
      const needsVisit = piece.instructionId && fingeringCard.supports(piece);
      async function authorizeVisit(eventId) {
        // Each successful start replaces the login's token. Home may stop
        // waiting, but the next start must follow the bounded prior request.
        const start = previousVisitStart.then(async () => {
          if (signal?.aborted || !canContinue() || !timing.owns()) return {outcome:'cancelled'};
          const result = await browserData.openFingeringVisit(piece, eventId, authority.credentialGeneration, currentUserId);
          // A late response owns only its own token, never a later visit.
          if (signal?.aborted && result.outcome === "opened") void browserData.closeFingeringVisit(result.visitToken, currentUserId);
          return result;
        });
        previousVisitStart = start.then(() => undefined, () => undefined);
        const visit = await readUntilCancelled(signal, () => start);
        if (visit.outcome !== "opened") {
          entryFailure = visit.outcome;
          return false;
        }
        visitToken = visit.visitToken;
        if (!signal?.aborted && canContinue()) return true;
        closeVisit();
        return false;
      }
      let opened;
      try {
        visitOpening = Boolean(needsVisit);
        opened = await recorder.open({
          assignmentId: piece.assignmentId,
          instructionId: piece.instructionId,
          pieceVersion: fingeringCard.supports(piece) ? piece.notation?.version ?? piece.version : piece.version,
          credentialGeneration: authority.credentialGeneration,
        }, needsVisit ? authorizeVisit : undefined);
      } catch (error) {
        closeVisit();
        throw error;
      } finally {
        visitOpening = false;
      }
      if (!opened && entryFailure === "visit_denied") {
        const latest = await recheckPlan(signal);
        if (signal?.aborted || !canContinue()) return false;
        applyAssignmentRead(latest);
        pieceStatus.textContent = "The passage could not be opened. Choose a current slot.";
      } else if (entryFailure === "edition_not_supported") {
        pieceStatus.textContent = "Personalized notation is unavailable for this edition. Choose another slot.";
      } else if (practiceAccessLost(entryFailure)) {
        onRecorderStatus(entryFailure);
      } else if (!opened) {
        pieceStatus.textContent = entryFailure ? "Personalized notation is unavailable. Reconnect and reopen the passage."
          : "Practice is already open in another tab or unavailable here.";
      }
      if (signal?.aborted || !canContinue()) {
        closeVisit();
        await recorder.cancelOpen();
        return false;
      }
      return opened;
    },
    canContinue,
    async cancel() {
      closeVisit();
      try { await recorder.cancelOpen(); }
      finally { timing.leave(previousVisitStart); }
    },
    pause: (elapsedMs, checkpoint) => recorder.pause(elapsedMs, checkpoint),
    resume: async resumedAt => {
      const resumed = await recorder.resume(resumedAt);
      if (!resumed) releasePractice();
      return resumed;
    },
    finish: async (elapsedMs, policy = {closedSheet:accessBlocked}) => {
      try {
        await recorder.finish(elapsedMs, policy);
      } catch (error) {
        if (manualRetryUnavailable(policy)) releasePractice();
        throw error;
      }
      releasePractice();
    },
    onUnavailable: (message) => {
      if (accessBlocked) activityMessage.textContent = 'Practice time could not be saved. Reopen Practice to recover the last checkpoint.';
      else pieceStatus.textContent = message;
    },
  };
  practiceHost = mountPractice({ pieces: initialPieces, presentation: fingeringCard, lifecycle });
  piecesSection.hidden = false;
  modePicker.hidden = false;
  summaryLink.hidden = false;
  const mayOpenActivity = () => canContinue() && !recall?.active() && practiceHost.isHome();
  earTraining = mountStudentEarTraining({ browserData, actorId: current.userId,
    home: document.querySelector("#home"), pieceList,
    canOpen: () => mayOpenActivity() && document.querySelector("#warm-up")?.hidden !== false,
    onAccessLost:onActivityAccessLost });
  warmUp = mountStudentWarmUp({ browserData, actorId: current.userId,
    home: document.querySelector("#home"), pieceList, canOpen: () => mayOpenActivity() && !earTraining?.isOpen(),
    onAccessLost:onActivityAccessLost });
}

function commentNode(comment) {
  const paragraph = document.createElement("p");
  paragraph.textContent = comment;
  return paragraph;
}

function messageForFailure(outcome) {
  if (outcome === "configuration_error") return "This site is not configured for login.";
  if (outcome === "student_cardinality_violation") {
    return "This account has an unexpected data error.";
  }
  return "Could not load this account.";
}

function retryPageWhenOnline() {
  window.addEventListener("online", () => window.location.reload(), { once: true });
}

function practiceDirectory() {
  const url = new URL(window.location.href);
  if (url.pathname.endsWith("/index.html")) {
    url.pathname = url.pathname.slice(0, -"index.html".length);
  } else if (!url.pathname.endsWith("/")) {
    url.pathname += "/";
  }
  url.search = "";
  url.hash = "";
  return url;
}
