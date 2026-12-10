import { createPianoTransport } from './player-entry.js';
import { createExerciseFlow } from '../../docs/ear-training/exercise-flow.js';

// Both entry origins will mount this same ephemeral flow after .13 lands.
export function createEarTrainingFlow(options) {
  return createExerciseFlow({ ...options, createPlayer: createPianoTransport });
}
