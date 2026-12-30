import { materialDeck } from '../assigned-catalog.js?material=1';
import { coordinationDeck } from './coordination/progress.js';
import { redSegments } from "../../red-segments.js";
import { cardsForPassage, imagePassageEdition } from '../../passage-catalog.js';

const noteSlots = ["teacher_note_1", "teacher_note_2", "teacher_note_3"];
const pieceSlots = ["piece_1", "piece_2", "piece_3"];

export function studentComments(student) {
  return noteSlots
    .map((slot) => student[slot])
    .filter((value) => typeof value === "string" && value.trim() !== "")
    .map((value) => value.trim());
}

export function buildStudentHome(student, catalog) {
  const comments = studentComments(student);
  const catalogBySlug = new Map(catalog.map((piece) => [piece.id, piece]));
  const seenSlugs = new Set();
  const pieces = [];
  let unavailable = 0;

  for (const slot of pieceSlots) {
    const value = student[slot];
    const slug = typeof value === "string" ? value.trim() : "";
    if (!slug || seenSlugs.has(slug)) continue;
    seenSlugs.add(slug);

    const piece = catalogBySlug.get(slug);
    if (piece?.assetsAvailable !== false && typeof piece?.label === "string" && Array.isArray(piece.cards) && piece.cards.length > 0) {
      pieces.push(piece);
    } else {
      unavailable += 1;
    }
  }

  return { comments, pieces, hasAssignedPiece: seenSlugs.size > 0, unavailable };
}

const handLabel = {left:"Left hand", right:"Right hand", together:"Hands together"};

function scopedPiece(piece, slot) {
  const {firstBar, lastBar, hands, position, assignmentId, instructionId} = slot;
  const assigned = {...piece, assignmentId, instructionId, hands, firstBar, lastBar, position};
  if (piece.id === materialDeck.slug) {
    if (position !== materialDeck.position || !instructionId || hands !== 'together' || firstBar !== null || lastBar !== null) {
      throw Error('Invalid New Material slot');
    }
    return {...assigned, material:true, slotLabel:piece.label};
  }
  if (piece.id === coordinationDeck.slug) {
    if (position !== coordinationDeck.position || !instructionId || hands !== 'together' || firstBar !== null || lastBar !== null) {
      throw Error('Invalid coordination slot');
    }
    return {...assigned, coordination:true, slotLabel:piece.label};
  }
  const passageCards = cardsForPassage(imagePassageEdition(piece), {firstBar, lastBar});
  if (piece.id === 'mozart-k545-1-red' && hands === 'together' && firstBar === null && lastBar === null) {
    return {...assigned, passageCards,
      drill:redSegments, slotLabel:"Coordination"};
  }
  passageCards.reverse(); // The Practice host browses a reverse-chronological card list.
  const bars = firstBar === null ? "Whole piece" : firstBar === lastBar ? "Bar " + firstBar : "Bars " + firstBar + "–" + lastBar;
  return {...assigned, passageCards,
    slotLabel:"Slot " + position + " · " + piece.label + " · " + handLabel[hands] + " · " + bars};
}

export function buildAssignmentHome(assignments, catalog) {
  const bySlug = new Map(catalog.map((piece) => [piece.id, piece]));
  const pieces = [];
  let unavailable = 0;
  for (const assignment of assignments) {
    const piece = bySlug.get(assignment.slug);
    if (piece?.assetsAvailable !== false && piece?.version && Array.isArray(piece.cards) && piece.cards.length > 0) {
      try {
        pieces.push(assignment.instructionId || piece.id === coordinationDeck.slug || piece.id === materialDeck.slug
          ? scopedPiece(piece, assignment) : {...piece, assignmentId:assignment.assignmentId});
      } catch { unavailable++; }
    } else {
      unavailable += 1;
    }
  }
  return { pieces, hasAssignedPiece: assignments.length > 0, unavailable };
}
