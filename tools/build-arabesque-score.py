"""Reproduce the 33 written Arabesque bars from the Artmender card edition."""
import json
from pathlib import Path
import re
import sys
import xml.etree.ElementTree as ET

from score_registration import registration_inventory

ROOT = Path(__file__).resolve().parents[1]
SLUG = "burgmuller-op-100-no-2-arabesque"
SOURCE = ROOT / "artmended" / SLUG
TARGET = ROOT / "docs/scores" / SLUG / "score.musicxml"
PITCH = re.compile(r"([a-g])(is|es)?([,']*)(!)?(?:-([1-5]))?")
NOTE_TYPES = {2: "half", 4: "quarter", 8: "eighth", 16: "16th"}


def add(parent, name, value=None, **attrs):
    element = ET.SubElement(parent, name, attrs)
    if value is not None:
        element.text = str(value)
    return element


def pitches(event):
    if not event["pitched"]:
        return []
    token = event["token"]
    names = token[1:token.index(">")].split() if token.startswith("<") else [re.sub(r"[0-9.]+$", "", token)]
    return [PITCH.fullmatch(name).groups() for name in names]


def direction(bar, staff, label, dynamic=False, above=False):
    mark = add(bar, "direction", placement="above" if above else "below")
    dest = add(mark, "direction-type")
    if dynamic:
        add(add(dest, "dynamics"), label)
    else:
        add(dest, "words", label, **{"font-style": "italic"})
    add(mark, "staff", staff)


def write_staff(bar, measure, staff, fingering):
    duration = measure["inherited_duration"]
    events = measure["events"]
    source = measure["lilypond"]
    beam = False
    elapsed = 0
    accidentals = {}
    for i, event in enumerate(events):
        end = events[i+1]["source_start"] if i+1 < len(events) else len(source)
        suffix = source[event["source_end"]:end]
        for dynamic in re.findall(r"\\(?:dynamic\s+|_?)(sf|f|p)\b", suffix):
            direction(bar, staff, dynamic, dynamic=True, above=staff == 2)
        for word in re.findall(r'\\italic "([^"]+)"', suffix):
            direction(bar, staff, word, above=staff == 2 or word in ("a tempo", "risoluto"))
        duration = event["explicit_duration"] or duration
        kind = int(duration.rstrip("."))
        dotted = duration.endswith(".")
        ticks = 16 // kind
        ticks += ticks // 2 if dotted else 0
        names = pitches(event)
        first = fingering if names else None
        if names:
            fingering = None
        # The source beams sixteenths by four and explicitly brackets its eighths.
        start = "[" in suffix or (kind == 16 and i == 0)
        stop = "]" in suffix or (kind == 16 and i == 3)
        beam = beam or start
        for member, pitch in enumerate(names or [None]):
            note = add(bar, "note")
            if member:
                add(note, "chord")
            accidental = finger = None
            suggestion = False
            if pitch:
                step, alteration, marks, forced, digit = pitch
                octave = 3 + marks.count("'") - marks.count(",")
                alter = {"is": 1, "es": -1, None: 0}[alteration]
                dest = add(note, "pitch")
                add(dest, "step", step.upper())
                if alter:
                    add(dest, "alter", alter)
                add(dest, "octave", octave)
                if forced or alter != accidentals.get((step, octave), 0):
                    accidental = ["flat", "natural", "sharp"][alter+1]
                accidentals[step, octave] = alter
                explicit = re.search(r"-([1-5])", suffix)
                finger = digit or (explicit[1] if explicit else None)
                if first:
                    midi = 12*(octave+1) + dict(zip("cdefgab", (0,2,4,5,7,9,11)))[step] + alter
                    if first["midi_pitches"][member] != midi:
                        raise ValueError(f"Different card fingering target at bar {measure['number']}")
                    finger = first["inferred_fingers"][member]
                    suggestion = first["original_fingers"][member] is None
            else:
                add(note, "rest")
            add(note, "duration", ticks)
            tie = None
            if staff == 1 and pitch:
                if "~" in suffix:
                    tie = "start"
                elif measure["number"] in (9, 26) and i == 0:
                    tie = "stop"
            if tie:
                add(note, "tie", type=tie)
            add(note, "voice", staff)
            add(note, "type", NOTE_TYPES[kind])
            if dotted:
                add(note, "dot")
            if accidental:
                add(note, "accidental", accidental)
            add(note, "staff", staff)
            if beam and not member:
                for level in range(1, 3 if kind == 16 else 2):
                    add(note, "beam", "begin" if start else "end" if stop else "continue", number=str(level))
            marks = add(note, "notations")
            if tie:
                add(marks, "tied", type=tie)
            if not member:
                for symbol in re.findall(r"[()]", suffix):
                    add(marks, "slur", type="start" if symbol == "(" else "stop", number=str(staff))
                if "-." in suffix or re.search(r"[-_]>", suffix):
                    arts = add(marks, "articulations")
                    add(arts, "staccato" if "-." in suffix else "accent")
                if r"\fermata" in suffix:
                    add(marks, "fermata")
            if finger:
                add(add(marks, "technical"), "fingering", ("R" if staff == 1 else "L")+str(finger),
                    **({"parentheses": "yes"} if suggestion else {}))
            if not len(marks):
                note.remove(marks)
        if stop:
            beam = False
        elapsed += ticks
    if elapsed != 8 or beam:
        raise ValueError(f"Incomplete staff at bar {measure['number']}")


def barline(bar, location, repeat=None, ending=None):
    line = add(bar, "barline", location=location)
    if repeat:
        add(line, "bar-style", "heavy-light" if repeat == "forward" else "light-heavy")
    if ending:
        label, kind = ending
        add(line, "ending", number=str(label), type=kind)
    if repeat:
        add(line, "repeat", direction=repeat)


def build():
    score = json.loads((SOURCE / "score.json").read_bytes())
    fingers = {(r["staff"], r["measure"]): r for r in json.loads((SOURCE / "fingering.json").read_bytes())["records"]}
    root = ET.Element("score-partwise", version="4.0")
    add(add(add(root, "part-list"), "score-part", id="P1"), "part-name", "Piano")
    part = add(root, "part", id="P1")
    endings = {10: 1, 11: 2, 27: 1, 28: 2}
    for number in range(1, 34):
        bar = add(part, "measure", number=str(number))
        if number in (1,17,20):
            attrs = add(bar, "attributes")
            if number == 1:
                add(attrs, "divisions", 4)
                key = add(attrs, "key")
                add(key, "fifths", 0)
                add(key, "mode", "minor")
                time = add(attrs, "time")
                add(time, "beats", 2)
                add(time, "beat-type", 4)
                add(attrs, "staves", 2)
            for staff in ([1,2] if number == 1 else [2]):
                treble = staff == 1 or number == 17
                clef = add(attrs, "clef", number=str(staff))
                add(clef, "sign", "G" if treble else "F")
                add(clef, "line", 2 if treble else 4)
        if number in (3,12):
            barline(bar, "left", repeat="forward")
        if number in endings:
            barline(bar, "left", ending=(endings[number], "start"))
        for staff, name in [(1,"upper"), (2,"lower")]:
            if staff == 2:
                add(add(bar, "backup"), "duration", 8)
            write_staff(bar, score[name+"_staff"]["measures"][number-1], staff, fingers.get((name,number)))
        if number in endings:
            first = endings[number] == 1
            barline(bar, "right", repeat="backward" if first else None,
                    ending=(endings[number], "stop" if first else "discontinue"))
        elif number == 33:
            add(add(bar, "barline", location="right"), "bar-style", "light-heavy")
    ET.indent(root, space="  ")
    return ET.tostring(root, encoding="utf-8", xml_declaration=True) + b"\n"


if __name__ == "__main__":
    output = build()
    if sys.argv[1:] == ["--write"]:
        TARGET.write_bytes(output)
    elif sys.argv[1:] == ["--registration-inventory"]:
        print(json.dumps(registration_inventory(TARGET, SLUG, 33, 285), separators=(",", ":")))
    elif sys.argv[1:] or TARGET.read_bytes() != output:
        sys.exit("Published MusicXML differs from the card edition.")
