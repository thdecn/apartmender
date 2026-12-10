import { createPianoTransport } from './player-entry.js';
import { createExerciseFlow } from '../../docs/ear-training/exercise-flow.js';

// Both entry origins mount this same ephemeral flow.
export function createEarTrainingFlow(options) {
  return createExerciseFlow({ ...options, createPlayer: createPianoTransport });
}
