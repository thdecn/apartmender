import { resumeMaterialCleanup } from './material-storage.js';

resumeMaterialCleanup();
window.addEventListener('pageshow', resumeMaterialCleanup);
