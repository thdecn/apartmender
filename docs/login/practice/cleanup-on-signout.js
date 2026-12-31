import { resumePracticeCleanup } from './revocation.js?material=1&recall=1';
import { createSessionJournal } from './session-journal.js?coordination=1&handoff=1&recovery=1';
import { createSessionRecorder, scopedPartition } from './session-recorder.js?coordination=1&passages=1&visits=1&handoff=1&recovery=1';
import { resumeMaterialCleanup } from './material-storage.js';

function resume() {
  resumeMaterialCleanup();
  void resumePracticeCleanup(userId => {
    const journal = createSessionJournal(window.indexedDB);
    return [userId, scopedPartition(userId)].map(partitionKey =>
      createSessionRecorder({userId, partitionKey, journal}));
  });
}
resume();
window.addEventListener('pageshow', resume);
window.addEventListener('online', resume);
