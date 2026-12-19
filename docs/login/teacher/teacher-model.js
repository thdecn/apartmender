import { formatMinutes } from "../practice/weekly-summary-model.js";

export function teacherRows(students, catalog) {
  const titles = new Map(catalog.map((piece) => [piece.id, piece.label]));
  return students.flatMap((student) => {
    const week = student.completedWeek;
    const date = new Intl.DateTimeFormat("en-GB", { timeZone: week.studentTimeZone,
      day: "numeric", month: "short", year: "numeric" });
    const period = `${week.kind === "calendar" ? "Calendar week" : "Lesson week"}: ` +
      `${date.format(new Date(week.startsAt))} – ${date.format(new Date(week.endsAt))} (${week.studentTimeZone})`;
    const common = { studentId: student.studentId, name: student.name?.trim() || "Student", period };
    const noComparison = { average: "—", count: "—", change: "—", tone: "neutral" };
    const noHands = { left: "—", right: "—", together: "—" };
    function pieceRow(piece) {
      const hands = piece.handSeconds;
      return { ...common, title: titles.get(piece.slug) || `Unavailable Piece (${piece.slug})`,
        minutes: formatMinutes(piece.totalSeconds), ...(hands ? {
          left: formatMinutes(hands.left), right: formatMinutes(hands.right), together: formatMinutes(hands.together),
        } : noHands) };
    }
    const rows = student.pieces.map((piece) => ({
      ...pieceRow(piece), count: String(piece.baselineWeekCount),
      average: piece.baselineWeekCount ? formatMinutes(piece.baselineTotalSeconds / piece.baselineWeekCount) : "—",
      ...changeFor(piece),
    }));
    for (const piece of student.historicalPieces ?? []) {
      const row = pieceRow(piece);
      rows.push({ ...row, title: `${row.title} (archived)`, ...noComparison });
    }
    return rows.length ? rows : [{ ...common, title: "No current Pieces", minutes: "—", ...noHands, ...noComparison }];
  });
}

function changeFor(piece) {
  if (piece.baselineStatus === "no_baseline") return { change: "No baseline yet", tone: "neutral" };
  // Decide sign with the exact numerator before display rounding.
  const numerator = BigInt(piece.totalSeconds) * BigInt(piece.baselineWeekCount) - BigInt(piece.baselineTotalSeconds);
  if (numerator === 0n) return { change: "0%", tone: "neutral" };
  const magnitude = Math.abs(Number(numerator) * 100 / piece.baselineTotalSeconds);
  return { change: `${numerator > 0n ? "+" : "−"}${magnitude < 0.05 ? "<0.1" : magnitude.toFixed(1)}%`,
    tone: numerator > 0n ? "positive" : "negative" };
}
