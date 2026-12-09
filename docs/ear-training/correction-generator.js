import { generatePhrase } from './phrase-generator.js';

// Canonical intended notes stay separate from signature-only editable notation.
export const generateCorrection = (seed, options) => generatePhrase(seed, 'correction', options);
