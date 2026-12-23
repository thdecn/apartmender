# Grade 2 · Christian Petzold, Minuet No. 2 in G minor

**ABRSM Piano Practical Grades 2027 & 2028, Grade 2, List A, No. 2.** The syllabus names the minuet from the *Clavierbüchlein for Anna Magdalena Bach of 1725*. Its catalogue number is BWV Anh. 115. The two independent keyboard lines include off-beat eighths, sixteenths, and simultaneous chord tones at the cadences. [ABRSM syllabus](https://www.abrsm.org/sites/default/files/2026-06/Piano%20Practical%20Grades%20Qualification%20Specification%202027%20%26%202028.pdf)

**Edition and rights.** Allen Garvin’s solo keyboard typesetting of the Bach-Gesellschaft edition, Mutopia-2015/08/21-76, explicitly places the engraving in the public domain. Mutopia files it under Bach and credits the attribution to Christian Petzold in the score. The accompanying MusicXML and MIDI derive from this public-domain source. [Mutopia score and rights](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=76) · [LilyPond source](https://www.mutopiaproject.org/ftp/BachJS/BWVAnh115/anna-magdalena-05/anna-magdalena-05.ly)

**Fixture edition.** Both files play the two 16-bar sections once in written order. The MusicXML uses one grand staff, collects equal-duration right-hand voices into chords at the two cadences, and retains the ornament signs. The MIDI was exported from the MusicXML using the written pitches and full nominal durations, with ornaments left unrealized. It uses separate piano tracks for the hands, uniform attack velocity 75, 480 ticks per quarter, and the source’s constant quarter-note tempo of 140 in 3/4. The 199 attacks and releases match an independent LilyPond compilation of the source played once, including pitch and exact quarter-note positions. The MIDI Lab importer accepts the pair at tick zero and reports 41.142816 seconds over 32 bars.

**Listening reference.** The Harp Pianist identifies the same minuet as Grade 2 A2 in the 2027–28 syllabus. The video is linked for listening only. [Watch the piano performance](https://www.youtube.com/watch?v=OpyICfg3G-I)

## MIDI Lab comparison

Across the 32 written bars, MIDI Lab reconstructed all 199 attacks with zero missing or extra pitches, zero rhythm differences and zero decisions for musical review. This run uses the fixture’s written pitches and durations, with the printed ornaments left unrealized. Run `npm run lab:verify` from `experiments/rec-demo` to repeat the browser comparison alongside Reinagle and the starter fixtures.

**Staff placement.** Seven D4s (bars 4, 8, 12, 13, 24, 25 and 28) and six C4s (bars 4, 8, 12, 14, 24 and 26) move from the lower staff in the reference to the upper staff in the reconstruction. At bar 32, beat 1, the reference’s upper-staff B♭3 appears on the lower staff as A♯3.

**Tie spelling.** The bass notes at bar 16, beat 2 (B♭2, generated as A♯2), and bar 32, beat 2 (G2), have different tie spellings. Both preserve the original attack and release.
