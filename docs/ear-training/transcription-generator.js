import { generatePhrase } from './phrase-generator.js';
export { PHRASE_KEYS as TRANSCRIPTION_KEYS } from './phrase-generator.js';

// Preserve the accepted transcription interface and seed/context reproduction.
export const generateTranscription = (seed, options) => generatePhrase(seed, 'transcription', options);
