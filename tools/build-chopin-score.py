"""Reproduce the two hand-study staves from the retained Chopin card edition."""
from collections import defaultdict
from fractions import Fraction
from hashlib import sha256
from pathlib import Path
from typing import NamedTuple
import json
import re
import sys
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
SLUG = "chopin-op28-no4-prelude"
PACKAGE = ROOT / "artmended" / SLUG
DEST = ROOT / "docs/scores" / SLUG / "score.musicxml"
STEP = dict(zip("cdefgab", [0, 2, 4, 5, 7, 9, 11]))
ALTER = {"": 0, "is": 1, "isis": 2, "es": -1, "eses": -2}
TYPES = {1: "whole", 2: "half", 4: "quarter", 8: "eighth", 16: "16th"}
PITCH = re.compile(r"([a-g])(isis|eses|is|es)?([,']*)[!?]*")


def read(name):
    return json.loads((PACKAGE / name).read_bytes())


def child(parent, name, value=None, **attrs):
    node = ET.SubElement(parent, name, attrs)
    if value is not None:
        node.text = str(value)
    return node


def spelled_pitches(token):
    result = []
    for step, alteration, marks in PITCH.findall(token):
        octave = 3 + marks.count("'") - marks.count(",")
        alter = ALTER[alteration]
        result.append((12 * (octave + 1) + STEP[step] + alter, step.upper(), alter, octave))
    return result


class Rhythm(NamedTuple):
    length: Fraction
    kind: int
    dotted: bool


def written_duration(kind, dotted):
    return Fraction(3, 2 * kind) if dotted else Fraction(1, kind)


def group_attacks_by_onset(measure, anchors, staff):
    # The native event inventory supplies sounding durations (including tuplets)
    # and independently checks the spelling extracted from each LilyPond token.
    offsets = defaultdict(Fraction)
    durations = defaultdict(lambda: measure["inherited_duration"])
    attacks = defaultdict(list)
    source = measure["lilypond"]
    for entry in measure["events"]:
        voice = entry["voice"]
        if entry["kind"] == "skip":
            continue  # parallel spacer-only dynamics lanes
        number = measure["number"]
        value = entry["explicit_duration"] or durations[voice]
        durations[voice] = value
        kind = int(value.rstrip("."))
        dotted = value.endswith(".")
        written = written_duration(kind, dotted)
        pitches = spelled_pitches(entry["token"]) if entry["pitched"] else []
        grace = False
        length = written
        if pitches:
            anchor = next(anchors)
            assert anchor["measure"] == number and anchor["staff"] == staff
            assert [p[0] for p in pitches] == anchor["source_order_midi_pitches"]
            length = Fraction(anchor["native_main_duration"])
            # Both grace notes in this edition are isolated acciaccaturas.
            grace = bool(re.search(r"\\acciaccatura\s*$", source[:entry["source_start"]]))
        onset = offsets[voice]
        attacks[onset, not grace].append((pitches, Rhythm(length, kind, dotted)))
        if not grace:
            offsets[voice] += length
    assert all(value == (Fraction(1, 4) if measure["number"] == 0 else 1) for value in offsets.values())
    return attacks


def emit_hand(measure, groups, written_bar, hand, suggestions):
    # In 24–25 the treble melody and its simultaneous cross-staff chords
    # are played by one hand. Their attacks/releases coincide exactly.
    tied = {(8, Fraction(3, 4)): "start", (9, Fraction(0)): "stop",
            (20, Fraction(0)): "start", (20, Fraction(3, 4)): "stop"}
    accidentals = {}
    # Cautionary signs explicitly requested with ! in the retained LilyPond.
    cautionary = {("R", 5, 71), ("R", 12, 67), ("R", 18, 74),
                  ("L", 24, 35), ("L", 24, 47)}
    for (onset, principal), voices in sorted(groups.items()):
        rhythm = voices[0][1]
        assert all(other == rhythm for _, other in voices)
        length, kind, dotted = rhythm
        pitches = sorted(pitch for notes, _ in voices for pitch in notes)
        first = suggestions if onset == 0 and principal else {}
        if first:
            assert sorted(first) == [p[0] for p in pitches]
        for i, pitch in enumerate(pitches or [None]):
            note = child(measure, "note")
            if not principal:
                child(note, "grace", slash="yes")
            if i:
                child(note, "chord")
            if pitch:
                midi, step, alter, octave = pitch
                dest = child(note, "pitch")
                child(dest, "step", step)
                if alter:
                    child(dest, "alter", alter)
                child(dest, "octave", octave)
            else:
                child(note, "rest")
            if principal:
                ticks = length * 4 * 48
                assert ticks.denominator == 1
                child(note, "duration", int(ticks))
            tie = tied.get((written_bar, onset)) if hand == "R" else None
            if tie:
                child(note, "tie", type=tie)
            child(note, "voice", 1 if hand == "R" else 2)
            child(note, "type", TYPES[kind])
            if dotted:
                child(note, "dot")
            if pitch:
                previous = accidentals.get((step, octave), 1 if step == "F" else 0)
                forced = (hand, written_bar, midi) in cautionary and (step, octave) not in accidentals
                if alter != previous or forced:
                    child(note, "accidental", {-2: "flat-flat", -1: "flat", 0: "natural",
                                               1: "sharp", 2: "double-sharp"}[alter])
                accidentals[step, octave] = alter
            nominal = written_duration(kind, dotted)
            if nominal != length:
                ratio = nominal / length
                mod = child(note, "time-modification")
                child(mod, "actual-notes", ratio.numerator)
                child(mod, "normal-notes", ratio.denominator)
            child(note, "staff", 1 if hand == "R" else 2)
            marks = child(note, "notations")
            if tie:
                child(marks, "tied", type=tie)
            if i == 0:
                if (written_bar, onset) == (23, Fraction(1, 2)) or written_bar == 25:
                    child(marks, "fermata")
                if hand == "R" and (written_bar, onset) == (16, Fraction(1, 2)):
                    child(child(marks, "ornaments"), "turn")
            if first and pitch and first[midi]:
                child(child(marks, "technical"), "fingering", f"{hand}{first[midi]}", parentheses="yes")
            if not len(marks):
                note.remove(marks)


def beam_groups(heads, ranges):
    """Beam attack heads as grouped in the retained reference page."""
    for first, last in ranges:
        for i in range(first, last + 1):
            note = heads[i]
            beam = ET.Element("beam", number="1")
            beam.text = "begin" if i == first else "end" if i == last else "continue"
            marks = note.find("notations")
            note.insert(list(note).index(marks) if marks is not None else len(note), beam)
            if note.findtext("type") == "16th":
                hook = ET.Element("beam", number="2")
                hook.text = "backward hook"
                note.insert(list(note).index(beam) + 1, hook)


def expression(root, native):
    # Editorial signs from the retained Peters/Mutopia engraving. Indices count
    # attacks/rests in each hand, so a four-note chord receives one marking.
    phrasing = {
        "upper": [(0, 0, "start"), (8, 0, "stop"), (8, 1, "start"), (10, 0, "stop"),
                  (10, 1, "start"), (11, 0, "stop"), (11, 2, "start"), (13, 0, "stop"),
                  (13, 0, "start"), (19, 0, "stop"), (19, 2, "start"), (23, 0, "stop"),
                  (24, 0, "start"), (25, 0, "stop")],
        "lower": [(1, 0, "start"), (12, 0, "stop"), (13, 0, "start"), (17, 0, "stop"),
                  (17, 1, "start"), (23, 0, "stop"), (24, 0, "start"), (25, 0, "stop")],
    }
    words = {(0, 0): "Largo", (0, 1): "espressivo", (16, 2): "stretto",
             (18, 5): "dim.", (21, 0): "smorz."}
    dynamics = {(0, 0): "p", (13, 0): "p", (17, 0): "f", (19, 0): "p", (24, 0): "pp"}
    # The source's simultaneous hairpin/spacer voice is presented on the melody.
    wedges = {(9, 1): ["crescendo"], (9, 2): ["stop"], (9, 3): ["diminuendo"], (9, 6): ["stop"],
              (12, 2): ["crescendo"], (12, 5): ["stop"], (12, 6): ["diminuendo"], (12, 8): ["stop"],
              (16, 0): ["crescendo"], (16, 2): ["stop"], (16, 3): ["diminuendo"], (16, 5): ["stop"],
              (17, 0): ["crescendo"], (17, 3): ["stop"], (17, 4): ["diminuendo"], (18, 4): ["stop"],
              (20, 1): ["crescendo"], (20, 2): ["stop"], (21, 0): ["diminuendo"], (22, 0): ["stop"]}
    lines = (PACKAGE / "preparation/score.prepared.ly").read_text().splitlines()
    for bar, measure in enumerate(root.findall("part/measure")):
        for staff, name in [(1, "upper"), (2, "lower")]:
            heads = [n for n in measure.findall("note")
                     if n.findtext("staff") == str(staff) and n.find("chord") is None]
            if name == "upper":
                groups = {0: [(0, 1)], 7: [(1, 2)], 9: [(1, 2), (3, 6)],
                          12: [(0, 3), (4, 8)], 16: [(0, 1), (4, 5)],
                          17: [(0, 3), (4, 7)], 18: [(0, 4)], 20: [(1, 2)]}
                beam_groups(heads, groups.get(bar, []))
                for first, last in ({12: [(6, 8)], 18: [(2, 4)]}.get(bar, [])):
                    child(notations(heads[first]), "tuplet", type="start", bracket="yes")
                    child(notations(heads[last]), "tuplet", type="stop")
            elif len(heads) == 8:
                beam_groups(heads, [(0, 1), (2, 3), (4, 7)] if bar == 18 else [(0, 3), (4, 7)])
            for b, i, mark in phrasing[name]:
                if b == bar:
                    child(notations(heads[i]), "slur", type=mark, number="1")
            if name == "upper":
                for i, note in enumerate(heads):
                    key = (bar, i)
                    for tag, value in [("words", words.get(key)), ("dynamics", dynamics.get(key))]:
                        if value:
                            mark_direction(measure, note, tag, value, staff)
                    for wedge in wedges.get(key, []):
                        offset = {(9, 2): 18, (16, 2): 12}.get(key, 0) if wedge == "stop" else 0
                        mark_direction(measure, note, "wedge", wedge, staff, offset)
                    if key in ((8, 1), (12, 2)):
                        child(child(notations(note), "articulations"), "accent")
                # Clip the source text spanner at each barline for isolated cards.
                # The native spacer voice starts at 16 + 1/4 and ends at 18 + 1/2.
                if 16 <= bar <= 18:
                    start = heads[2] if bar == 16 else heads[0]
                    stop = heads[5] if bar == 18 else measure.find("backup")
                    mark_direction(measure, start, "bracket", "start", staff)
                    mark_direction(measure, stop, "bracket", "stop", staff)
            else:
                anchors = [a for a in native["events"] if a["staff"] == name and a["measure"] == bar]
                pitched = [n for n in heads if n.find("pitch") is not None]
                for note, anchor in zip(pitched, anchors, strict=True):
                    origin = anchor["source_origin"]
                    line = lines[origin["line"] - 1][origin["character"]:]
                    if len(anchor["midi_pitches"]) > 1:
                        line = line.split(">", 1)[1]
                    mark = re.search(r"\\sustain(On|Off)", re.split(r"\s", line, maxsplit=1)[0])
                    if mark:
                        mark_direction(measure, note, "pedal", "start" if mark[1] == "On" else "stop", staff)


def notations(note):
    marks = note.find("notations")
    return marks if marks is not None else child(note, "notations")


def mark_direction(measure, note, tag, value, staff, offset=0):
    direction = ET.Element("direction", placement="above" if tag == "bracket" or value in ("Largo", "stretto") else "below")
    kind = child(direction, "direction-type")
    if tag == "words":
        child(kind, tag, value)
    elif tag == "dynamics":
        child(child(kind, tag), value)
    elif tag == "bracket":
        child(kind, tag, type=value, **{"line-type": "dashed", "line-end": "none"})
    else:
        child(kind, tag, type=value, **({"line": "yes", "sign": "no"} if tag == "pedal" else {}))
    if offset:
        child(direction, "offset", offset)
    child(direction, "staff", staff)
    measure.insert(list(measure).index(note), direction)


def build():
    score = read("score.json")
    native = read("preparation/native-anchors.json")
    assert sha256((PACKAGE / "preparation/score.prepared.ly").read_bytes()).hexdigest() == native["prepared_source_sha256"]
    anchors = {staff: iter(sorted((a for a in native["events"] if a["staff"] == staff), key=lambda a: a["source_origin"]["offset"])) for staff in ("upper", "lower")}
    suggestions = {(r["staff"], r["measure"]): dict(zip(r["midi_pitches"], r["inferred_fingers"], strict=True))
                   for r in read("fingering.json")["records"]}
    root = ET.Element("score-partwise", version="4.0")
    part_list = child(root, "part-list")
    child(child(part_list, "score-part", id="P1"), "part-name", "Piano")
    part = child(root, "part", id="P1")
    for bar in range(26):
        measure = child(part, "measure", number=str(bar), **({"implicit": "yes"} if bar == 0 else {}))
        if not bar:
            attrs = child(measure, "attributes")
            child(attrs, "divisions", 48)
            key = child(attrs, "key")
            child(key, "fifths", 1)
            child(key, "mode", "minor")
            time = child(attrs, "time")
            child(time, "beats", 2)
            child(time, "beat-type", 2)
            child(attrs, "staves", 2)
            for index, (sign, line) in enumerate([("G", 2), ("F", 4)], 1):
                clef = child(attrs, "clef", number=str(index))
                child(clef, "sign", sign)
                child(clef, "line", line)
        for staff, hand in [("upper", "R"), ("lower", "L")]:
            source = score[staff + "_staff"]["measures"][bar]
            assert source["number"] == bar
            if hand == "L":
                child(child(measure, "backup"), "duration", 48 if bar == 0 else 192)
            emit_hand(measure, group_attacks_by_onset(source, anchors[staff], staff), bar, hand, suggestions.get((staff, bar), {}))
    assert all(next(a, None) is None for a in anchors.values())
    assert len(root.findall(".//pitch")) == read("preparation/source-note-preservation.json")["pitched_note_count"]
    expression(root, native)
    ET.indent(root, space="  ")
    return ET.tostring(root, encoding="utf-8", xml_declaration=True) + b"\n"


def registration_inventory():
    """Independently check the manifest against direct MusicXML note ordinals."""
    folder = DEST.parent
    provenance = json.loads((folder / "provenance.json").read_bytes())
    xml = DEST.read_bytes()
    manifest = (folder / "score-index.json").read_bytes()
    index = json.loads(manifest)
    if (provenance["editionId"] != "sha256:" + sha256(xml).hexdigest()
            or provenance["manifestSha256"] != sha256(manifest).hexdigest()
            or index["editionId"] != provenance["editionId"]
            or index["slug"] != SLUG or provenance["slug"] != SLUG):
        raise ValueError("Source or manifest differs from the pinned edition")
    measures = ET.fromstring(xml).findall("part/measure")
    inventory = []
    for i, (bar, entry) in enumerate(zip(measures, index["measures"], strict=True), 1):
        measure_id = f"m{i:06d}"
        notes = bar.findall("note")
        ordinals = [n for n, note in enumerate(notes, 1) if note.find("pitch") is not None]
        if (entry["measureId"] != measure_id or entry["sourceOrdinal"] != i
                or entry["sourceLabel"] != bar.get("number") or entry["sourceNoteCount"] != len(notes)
                or [n["sourceNoteOrdinal"] for n in entry["notes"]] != ordinals
                or [n["noteId"] for n in entry["notes"]] != [f"{measure_id}-n{n:06d}" for n in ordinals]):
            raise ValueError(f"Registry targets differ from the source in {measure_id}")
        inventory.append(ordinals)
    if len(inventory) != 26 or sum(map(len, inventory)) != 602:
        raise ValueError("Unexpected registry size")
    return inventory


if __name__ == "__main__":
    if sys.argv[1:] == ["--write"]:
        DEST.write_bytes(build())
    elif sys.argv[1:] == ["--registration-inventory"]:
        print(json.dumps(registration_inventory(), separators=(",", ":")))
    elif sys.argv[1:] or DEST.read_bytes() != build():
        sys.exit("Published score differs from the card edition; inspect before regenerating.")
