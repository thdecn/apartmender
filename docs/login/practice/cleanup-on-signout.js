import { resumePracticeCleanup, durableCleanupRecorders } from './revocation.js?material=1&recall=1';
import { resumeMaterialCleanup } from './material-storage.js';

function resume() {
  resumeMaterialCleanup();
  void resumePracticeCleanup(durableCleanupRecorders);
}
resume();
window.addEventListener('pageshow', resume);
window.addEventListener('online', resume);
