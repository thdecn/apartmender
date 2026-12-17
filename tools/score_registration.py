"""Verify sealed registration inputs against the original MusicXML note order."""
from hashlib import sha256
import json
import xml.etree.ElementTree as ET


def registration_inventory(source_file, slug, expected_measures, expected_notes):
    """Independently check the manifest against direct MusicXML note ordinals."""
    folder = source_file.parent
    provenance = json.loads((folder / "provenance.json").read_bytes())
    xml = source_file.read_bytes()
    manifest = (folder / "score-index.json").read_bytes()
    index = json.loads(manifest)
    if (provenance["editionId"] != "sha256:" + sha256(xml).hexdigest()
            or provenance["manifestSha256"] != sha256(manifest).hexdigest()
            or index["editionId"] != provenance["editionId"]
            or index["slug"] != slug or provenance["slug"] != slug):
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
    if len(inventory) != expected_measures or sum(map(len, inventory)) != expected_notes:
        raise ValueError("Unexpected registry size")
    return inventory
