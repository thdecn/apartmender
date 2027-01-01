import { isUuid } from '../teacher/teacher-practice.js';

// Bound the whole entry handshake while the recorder holds the Student's Practice lock.
// An RPC can commit despite a timeout. Close a token even when its reply arrives late.
export async function authorizeFingeringVisit({piece, eventId, generation, actor}, {request, identity, close, observeGeneration, timeoutMs = 15000}) {
  const {notation} = piece;
  if (!/^sha256:[a-f0-9]{64}$/.test(notation?.editionId) || !/^[a-f0-9]{64}$/.test(notation?.descriptor?.sha256)
    || notation.version !== 'sha256:'+notation.descriptor.sha256) return {outcome:'edition_not_supported'};

  const controller = new AbortController();
  let pendingToken, timer;
  function discardToken() {
    if (pendingToken) void close(pendingToken);
    pendingToken = undefined;
  }
  async function open() {
    const result = await request({
      requested_instruction_id:piece.instructionId, requested_event_id:eventId,
      requested_edition_id:notation.editionId, requested_descriptor_sha256:notation.descriptor.sha256,
    }, controller.signal);
    if (result.outcome) return result;
    const {data, error, status} = result;
    if (status === 401) return {outcome:'unauthenticated'};
    if (error?.code === '42501') return {outcome:'visit_denied'};
    if (error || data?.contractVersion !== 1) return {outcome:'visit_unavailable'};
    if (data.outcome === 'edition_not_supported') return {outcome:data.outcome};
    if (data.outcome !== 'opened' || !isUuid(data.visitToken)) return {outcome:'visit_unavailable'};
    pendingToken = data.visitToken;
    const matches = data.assignmentId === piece.assignmentId && data.instructionId === piece.instructionId
      && data.editionId === notation.editionId && data.hands === piece.hands
      && data.firstBar === piece.firstBar && data.lastBar === piece.lastBar;
    if (matches && Number.isSafeInteger(data.credentialGeneration) && data.credentialGeneration > generation) {
      observeGeneration?.(data.credentialGeneration);
    }
    if (!matches || controller.signal.aborted || data.credentialGeneration !== generation) {
      discardToken();
      return {outcome:'visit_denied'};
    }
    const current = await identity();
    if (current.outcome !== 'authenticated' || current.userId !== actor || controller.signal.aborted) {
      discardToken();
      return current.outcome === 'authenticated' ? {outcome:'identity_changed'} : current;
    }
    return {outcome:'opened', visitToken:pendingToken};
  }
  const deadline = new Promise(resolve => {
    timer = setTimeout(() => {
      controller.abort();
      discardToken();
      resolve({outcome:'visit_unavailable'});
    }, timeoutMs);
  });
  try { return await Promise.race([open(),deadline]); }
  finally { clearTimeout(timer); }
}
