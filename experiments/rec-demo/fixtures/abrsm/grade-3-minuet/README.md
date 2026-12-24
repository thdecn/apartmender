# Grade 3 · Minuet in G, BWV Anh. II 116

ABRSM lists the work as anonymous in the 2023 & 2024 Piano Practical Grades syllabus, Grade 3, List A no. 1, printed p. 25. The catalogue number identifies the minuet in the Notebook for Anna Magdalena Bach. Julian Lambert's piano performance names the same catalogue number and syllabus entry. The opening arpeggio, repeated notes and later triplet figures provide distinct patterns to compare across the two hands. The video is an external listening reference. [Official syllabus](https://www.abrsm.org/sites/default/files/2024-06/Piano%202023%20%26%202024%20Prac%20syllabus%2020230807.pdf#page=26) · [Julian Lambert on YouTube](https://www.youtube.com/watch?v=23WuYBseAWI)

Allen Garvin typeset *Menuet*, BWV Anh. 116, from the Bach-Gesellschaft edition and explicitly placed the engraving in the public domain. Mutopia credits J. S. Bach. The fixture follows the syllabus attribution of Anonymous. Its source is Mutopia-2013/01/06-77, last updated 6 January 2013. The MusicXML adaptation and MIDI export are dedicated under CC0 1.0. [Edition and rights statement](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=77) · [LilyPond source](https://www.mutopiaproject.org/ftp/BachJS/BWVAnh116/anna-magdalena-07/anna-magdalena-07.ly) · [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)

The MusicXML preserves both staves, the original pitches, written note lengths, beams and triplet slurs. It uses Garvin's playback tempo of quarter note = 125. Both repeated sections play once in written order, bars 1–16 followed by 17–40. The MIDI was exported directly from the saved MusicXML at 480 ticks per quarter with nominal note lengths, constant velocity 80, no pedal and no count-in. Both files begin at score zero.

LilyPond 2.26.0 independently compiled Garvin's edition. Its 310 note attacks, pitches and releases matched the export within one source MIDI tick (384 ticks per quarter). The rec-demo MIDI Lab imported the fixture pair in Chromium and returned 310 notes in 3/4 at 125 BPM over 57.6 seconds.

## MIDI Lab comparison

Across 40 written bars the reconstructed score preserves all 310 attacks with zero pitch or rhythm differences. The original straight-grid reconstruction reported ten onset and duration differences at beat 1 of bars 15 and 23. In both bars, three equal attacks and releases divide the quarter beat into thirds. MIDI Lab now recognizes each group from the reduced MIDI events and writes three eighth-note triplets.

The comparison found zero staff-placement or tie-spelling differences and zero decisions for musical review. Run `npm run lab:verify` in `experiments/rec-demo` to repeat the comparison alongside the earlier grades and starter fixtures.
