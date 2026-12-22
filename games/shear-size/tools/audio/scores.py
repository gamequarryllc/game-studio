"""The music of Shear Size, as data. All of it is our own: no borrowed or traditional tunes.

How to read a score
  A tune is a list of sections; a section is 8 or so bars with chords, a style of
  accompaniment and up to three written lines (lead, second, fill).
  Bars are split by "|". A note is name:beats, e.g. "f#5:1.5"; "r:1" is a rest and "~e5:2"
  has a small grace note from above. In 4/4 and 3/4 a beat is a crotchet, in 6/8 a quaver.
  A bar of chords is one chord, or several that share the bar evenly. "D/F#" puts F# in the bass.
  Every bar must add up to the tune's `beats`; check.py says so if one does not.

  lead    (instrument, line)      the tune
  second  (instrument, line)      a written counter-line, or "harmony" for a line worked out
                                  under the lead from the chords
  fill    (instrument, line)      small answers in the lead's rests
  style   walk | stride | jig | waltz | arp   what the ukulele and bass do
  level   how hard the section is played, about 0.8 to 1.05

Instruments: whistle, recorder, uke, nylon, kalimba, glock.
"""

# ---- A. A walk along a lane: D major, 4/4 with a light swing ----------------------------
LANE_A = ("d5:1 e5:.5 f#5:.5 a5:1.5 f#5:.5 | f#5:1 e5:.5 d5:.5 b4:2 | b4:.5 d5:.5 e5:.5 d5:.5 g5:1 f#5:1 | e5:3 r:1 | "
          "d5:1 e5:.5 f#5:.5 a5:1.5 a5:.5 | b5:1.5 a5:.5 g5:1 d5:1 | g5:1 f#5:.5 e5:.5 c#5:1 e5:1 | d5:3 r:1")
LANE_A_CHORDS = "D | Bm | G | A7 | D/F# | G | Em A7 | D"
LANE_B = ("g5:1.5 a5:.5 b5:1 g5:1 | bb5:2 a5:.5 g5:.5 d5:1 | a5:1.5 f#5:.5 d5:1 f#5:1 | f#5:2 d#5:1 r:1 | "
          "e5:1.5 f#5:.5 g5:1 b5:1 | a5:1.5 g5:.5 e5:1 c#5:1 | e5:1 g5:1 c6:1.5 b5:.5 | a5:3 r:1")
LANE = dict(
    name="lane", title="A Walk Down the Lane", bpm=100, beats=4, swing=0.585, key="D", seed=11,
    sections=[
        dict(style="walk", level=0.95, chords="D | G/D",
             fill=("uke", "r:4 | r:2 a4:.5 b4:.5 a4:1")),
        dict(style="walk", level=0.88, chords=LANE_A_CHORDS, lead=("whistle", LANE_A),
             fill=("kalimba", "r:4 | r:4 | r:4 | r:2 a5:.5 c#6:.5 e6:1 | r:4 | r:4 | r:4 | r:2 f#5:.5 a5:.5 d6:1")),
        dict(style="walk", level=0.98, chords=LANE_A_CHORDS, lead=("whistle", LANE_A.replace("e5:3", "~e5:3").replace("| b5:1.5", "| ~b5:1.5")),
             second=("recorder", "harmony"), brush=True,
             fill=("glock", "r:4 | r:3 f#5:.5 b5:.5 | r:4 | r:1.5 e6:.5 c#6:.5 a5:.5 g5:1 | r:4 | r:4 | r:4 | r:1.5 a5:.5 b5:.5 d6:.5 r:1")),
        dict(style="walk", level=0.92, chords="G | Gm6 | D/F# | B7 | Em | A7 | C | A7", lead=("nylon", LANE_B), brush=True,
             second=("recorder", "r:4 | d5:3 r:1 | r:4 | r:2 b4:1.5 r:.5 | r:4 | r:4 | c5:2 e5:2 | c#5:3 r:1"),
             fill=("glock", "r:4 | r:4 | r:4 | r:3 a5:.5 f#5:.5 | r:4 | r:4 | r:4 | r:1.5 c#6:.5 b5:.5 a5:.5 r:1")),
        dict(style="walk", level=1.0, brush=True, ending=True,
             chords="D | Bm | G | A7 | D/F# | G | Em A7 | Bm | Em A7 | D | D",
             lead=("whistle", "d5:1 e5:.5 f#5:.5 a5:1.5 f#5:.5 | f#5:1 e5:.5 d5:.5 b4:2 | b4:.5 d5:.5 e5:.5 d5:.5 g5:1 f#5:1 | ~e5:3 r:1 | "
                   "d5:1 e5:.5 f#5:.5 a5:1.5 a5:.5 | ~b5:1.5 a5:.5 g5:1 d5:1 | g5:1 f#5:.5 e5:.5 c#5:1 e5:1 | d5:3 r:1 | "
                   "g5:1 f#5:.5 e5:.5 c#5:1 e5:1 | d5:4 | r:4"),
             second=("recorder", "harmony"),
             fill=("glock", "r:4 | r:4 | r:4 | r:2 a5:.5 c#6:.5 e6:1 | r:4 | r:4 | r:4 | r:2 f#5:.5 b5:.5 d6:1 | r:4 | r:1 a5:.5 b5:.5 d6:.5 f#6:.5 a6:1 | r:4")),
    ])

# ---- B. Lambs at play: G major, a lilting 6/8 -------------------------------------------
LAMBS_A = ("g4:1 b4:1 d5:1 e5:2 d5:1 | b4:3 g4:2 a4:1 | c5:1 e5:1 g5:1 a5:2 g5:1 | f#5:2 e5:1 d5:2 r:1 | "
           "b5:2 g5:1 d5:2 g5:1 | e5:2 g5:1 c5:3 | c5:1 b4:1 a4:1 f#4:2 a4:1 | g4:5 r:1")
LAMBS_A_CHORDS = "G | Em | C | D | G/B | C | Am D7 | G"
LAMBS_B = ("e5:3 g5:2 f#5:1 | d5:3 b4:3 | c5:2 d5:1 e5:2 g5:1 | d5:5 r:1 | "
           "eb5:3 g5:2 eb5:1 | d5:2 b4:1 g4:3 | a4:2 c#5:1 e5:2 g5:1 | f#5:3 a5:2 r:1")
LAMBS_B_CHORDS = "Em | Bm | C | G | Cm | G/D | A7 | D7"
LAMBS = dict(
    name="lambs", title="Lambs in the Clover", bpm=216, beats=6, swing=0.5, key="G", seed=23,
    sections=[
        dict(style="jig", level=0.95, chords="G | C/G", fill=("kalimba", "r:6 | r:3 e5:1 d5:1 b4:1")),
        dict(style="jig", level=0.88, chords=LAMBS_A_CHORDS, lead=("nylon", LAMBS_A),
             fill=("kalimba", "r:6 | r:6 | r:6 | r:3 a5:1 f#5:1 d5:1 | r:6 | r:6 | r:6 | r:2 d5:1 g5:1 b5:2")),
        dict(style="jig", level=0.96, chords=LAMBS_A_CHORDS, lead=("whistle", LAMBS_A), oct=0, brush=True,
             second=("kalimba", "r:6 | r:3 b5:1 g5:1 e5:1 | r:6 | r:3 d6:1 a5:1 f#5:1 | r:6 | r:3 g5:1 e5:1 c5:1 | r:6 | r:2 d5:1 g5:1 b5:1 d6:1")),
        dict(style="jig", level=0.9, chords=LAMBS_B_CHORDS, lead=("recorder", LAMBS_B),
             fill=("glock", "r:6 | r:3 d5:1 f#5:1 b5:1 | r:6 | r:2 g5:1 b5:1 d6:2 | r:6 | r:3 d6:1 b5:1 g5:1 | r:6 | r:6")),
        dict(style="jig", level=1.0, chords=LAMBS_B_CHORDS, lead=("whistle", LAMBS_B), second=("recorder", "harmony"), brush=True,
             fill=("glock", "r:6 | r:3 b5:1 f#5:1 d5:1 | r:6 | r:2 d6:1 b5:1 g5:2 | r:6 | r:3 b5:1 d6:1 g6:1 | r:6 | r:3 d6:1 c6:1 a5:1")),
        dict(style="jig", level=1.0, brush=True, ending=True,
             chords="G | Em | C | D | G/B | C | Am D7 | Em | Cm6 | G/D D7 | G | G",
             lead=("whistle", "g4:1 b4:1 d5:1 ~e5:2 d5:1 | b4:3 g4:2 a4:1 | c5:1 e5:1 g5:1 ~a5:2 g5:1 | f#5:2 e5:1 d5:2 r:1 | "
                   "b5:2 g5:1 d5:2 g5:1 | e5:2 g5:1 c5:3 | c5:1 b4:1 a4:1 f#4:2 a4:1 | b4:5 r:1 | "
                   "c5:2 eb5:1 g5:3 | d5:2 b4:1 c5:1 a4:1 f#4:1 | g4:6 | r:6"),
             second=("nylon", "harmony"),
             fill=("glock", "r:6 | r:3 b5:1 g5:1 e5:1 | r:6 | r:3 a5:1 f#5:1 d5:1 | r:6 | r:6 | r:6 | r:2 g5:1 b5:1 e6:2 | r:6 | r:6 | r:1 d5:1 g5:1 b5:1 d6:1 g6:1 | r:6")),
    ])

# ---- C. Long shadows: F major, slow and dreamy ------------------------------------------
SHADOWS_A = ("a4:2 c5:1.5 d5:.5 | e5:3 c5:1 | d5:2 f5:1.5 d5:.5 | c5:3 r:1 | "
             "f5:2 e5:1 d5:1 | db5:3 bb4:1 | g4:1 bb4:1 d5:1 e5:1 | f5:3 r:1")
SHADOWS_A_CHORDS = "F | Am | Bbmaj7 | F/A | Dm | Bbm6 | C7 | F"
SHADOWS_B = ("d5:1 f5:1 bb5:2 | g5:3 e5:1 | a5:2 g5:1 e5:1 | f5:3 r:1 | "
             "g5:1.5 f5:.5 d5:2 | f5:2 ab5:2 | g5:2 f5:1 e5:1 | c5:3 r:1")
SHADOWS = dict(
    name="shadows", title="Long Shadows", bpm=80, beats=4, swing=0.5, key="F", seed=37,
    sections=[
        dict(style="arp", level=0.95, chords="F | Bbmaj7/F"),
        dict(style="arp", level=0.86, chords=SHADOWS_A_CHORDS, lead=("kalimba", SHADOWS_A)),
        dict(style="arp", level=0.95, chords="Bb | C | Am | Dm | Gm | Db | C7sus C7 | C7", lead=("recorder", SHADOWS_B),
             second=("kalimba", "r:4 | r:2 e5:.5 g5:.5 c6:1 | r:4 | r:1.5 a5:.5 f5:.5 d5:.5 r:1 | r:4 | r:4 | r:4 | r:1 e5:.5 g5:.5 bb5:1 r:1")),
        dict(style="arp", level=1.0, ending=True,
             chords="F | Am | Bbmaj7 | F/A | Dm | Bbm6 | C7 | F | Bbm6 | F | F",
             lead=("recorder", SHADOWS_A + " | db5:2 f5:2 | c5:4 | r:4"),
             second=("nylon", "r:4 | r:1 g5:1 e5:1 r:1 | r:4 | r:1 f5:.5 a5:.5 c6:1 r:1 | r:4 | r:1 f5:1 g5:1 r:1 | r:4 | r:1 a5:.5 g5:.5 f5:1 c5:1 | r:4 | r:4 | r:4"),
             fill=("glock", "r:4 | r:4 | r:4 | r:4 | r:4 | r:4 | r:4 | r:4 | r:4 | r:1 f5:.5 a5:.5 c6:1 f6:1 | r:4")),
    ])

# ---- D. A waltz at haymaking: A major, 3/4 ----------------------------------------------
HAY_A = ("c#5:2 b4:1 | a4:1 c#5:1 e5:1 | f#5:2 e5:1 | d5:2 r:1 | c#5:2 e5:1 | c#5:1 a4:1 f#4:1 | b4:2 d#5:1 | e5:2 r:1 | "
         "c#5:2 b4:1 | a4:1 c#5:1 e5:1 | a5:2 f#5:1 | f5:2 d5:1 | e5:2 c#5:1 | b4:1 d5:1 b4:1 | a4:3 | r:3")
HAY_A_CHORDS = "A | A/C# | D | D | A | F#m | B7 | E7 | A | A/C# | D | Dm | A/E | E7 | A | A"
HAY_B = ("f#5:1 a5:2 | f#5:2 d5:1 | e5:1 a5:2 | e5:2 r:1 | d5:1 g#5:2 | e5:2 d5:1 | c#5:1 e5:1 a5:1 | g5:2 r:1 | "
         "f#5:1 a5:2 | f5:1 a5:2 | e5:1 c#6:2 | a#5:2 r:1 | b5:2 a5:1 | g#5:1 f#5:1 d5:1 | c#5:1 b4:1 c#5:1 | a4:2 r:1")
HAY_B_CHORDS = "D | D/F# | A | A/C# | E7 | E7/G# | A | A7 | D | Dm | A/E | F#7 | Bm | E7 | A | A"
HAY = dict(
    name="hay", title="The Haymakers' Waltz", bpm=126, beats=3, swing=0.5, key="A", seed=41,
    sections=[
        dict(style="waltz", level=0.95, chords="A | E7/B | A | E7", fill=("kalimba", "r:3 | r:3 | r:1 e5:1 c#5:1 | b4:2 r:1")),
        dict(style="waltz", level=0.88, chords=HAY_A_CHORDS, lead=("recorder", HAY_A),
             fill=("uke", " | ".join(["r:3"] * 3 + ["r:1 d5:.5 f#5:.5 a5:1"] + ["r:3"] * 3 + ["r:1 b4:.5 d5:.5 g#5:1"] + ["r:3"] * 6 + ["r:1 c#5:.5 e5:.5 a5:1", "r:1 e5:1 e5:1"]))),
        dict(style="waltz", level=0.96, chords=HAY_B_CHORDS, lead=("nylon", HAY_B), brush=True,
             fill=("glock", " | ".join(["r:3"] * 3 + ["r:1 a5:.5 c#6:.5 e6:1"] + ["r:3"] * 3 + ["r:1 c#6:.5 a5:.5 g5:1"] + ["r:3"] * 3 + ["r:1 e6:.5 c#6:.5 a#5:1"] + ["r:3"] * 4))),
        dict(style="waltz", level=1.02, brush=True, ending=True,
             chords=HAY_A_CHORDS[:-len(" | A | A")] + " | F#m | D | A/E E7 E7 | A | A | A",
             lead=("whistle", HAY_A.replace("| a5:2", "| ~a5:2")[:-len(" | a4:3 | r:3")] + " | c#5:2 r:1 | f#5:2 d5:1 | c#5:1 b4:1 d5:1 | a4:3 | r:3 | r:3"),
             second=("recorder", "harmony"),
             fill=("glock", " | ".join(["r:3"] * 3 + ["r:1 a5:.5 f#5:.5 d5:1"] + ["r:3"] * 3 + ["r:1 g#5:.5 b5:.5 e6:1"] + ["r:3"] * 6 + ["r:1 f#5:.5 a5:.5 c#6:1", "r:3", "r:3", "r:1 c#5:1 e5:1", "a5:1 c#6:1 e6:1", "a6:3"]))),
    ])

# ---- E. Crumbs for the robin: C major, jolly, with a good swing --------------------------
ROBIN_A = ("e5:1 r:.5 g5:.5 e5:.5 d5:.5 c5:1 | a4:1 c5:.5 d5:.5 e5:1 r:1 | f5:1 r:.5 a5:.5 f5:.5 e5:.5 d5:1 | b4:1 d5:.5 e5:.5 d5:1 r:1 | "
           "e5:1 r:.5 g5:.5 c6:1 b5:.5 a5:.5 | g5:1 e5:.5 c#5:.5 a4:1 c#5:1 | d5:.5 f#5:.5 a5:1 g5:.5 f5:.5 d5:1 | c5:1 e5:.5 d5:.5 c5:1 r:1")
ROBIN_A_CHORDS = "C | Am | F | G7 | C/E | A7 | D7 G7 | C"
ROBIN_B = ("a5:1.5 g5:.5 f5:1 c5:1 | ab5:1.5 g5:.5 f5:1 c5:1 | g5:1 e5:1 c5:1.5 d5:.5 | e5:2 c#5:1 r:1 | "
           "f5:1 a5:1 d5:1 e5:1 | f5:1 d5:1 b4:1 d5:1 | c5:1 eb5:1 ab5:1.5 g5:.5 | g5:3 r:1")
ROBIN = dict(
    name="robin", title="Crumbs for the Robin", bpm=104, beats=4, swing=0.60, key="C", seed=53,
    sections=[
        dict(style="stride", level=0.95, chords="C Am | F G7", fill=("glock", "r:4 | r:2 g5:.5 a5:.5 b5:1")),
        dict(style="stride", level=0.9, chords=ROBIN_A_CHORDS, lead=("nylon", ROBIN_A),
             fill=("glock", "r:4 | r:3 e5:.5 a5:.5 | r:4 | r:3 b5:.5 g5:.5 | r:4 | r:4 | r:4 | r:3 g5:.5 c6:.5")),
        dict(style="stride", level=0.98, chords=ROBIN_A_CHORDS, lead=("whistle", ROBIN_A), second=("uke", "harmony"), brush=True,
             fill=("glock", "r:4 | r:3 a5:.5 e5:.5 | r:4 | r:3 d6:.5 b5:.5 | r:4 | r:4 | r:4 | r:3 c6:.5 e6:.5")),
        dict(style="stride", level=0.92, chords="F | Fm | C/E | A7 | Dm | G7 | Ab | G7", lead=("recorder", ROBIN_B), brush=True,
             second=("kalimba", "r:4 | r:4 | r:2 e5:.5 g5:.5 r:1 | r:1.5 c#6:.5 a5:.5 g5:.5 e5:1 | r:4 | r:4 | r:4 | r:1.5 b5:.5 a5:.5 g5:.5 f5:1")),
        dict(style="stride", level=1.03, brush=True, ending=True,
             chords="C | Am | F | G7 | C/E | A7 | D7 G7 | A7 | D7 G7 | C F | C",
             lead=("whistle", " | ".join(ROBIN_A.split(" | ")[:7]) + " | e5:2 c#5:1 r:1 | d5:.5 f#5:.5 a5:1 b5:.5 a5:.5 g5:.5 b4:.5 | c5:1 r:3 | r:4"),
             second=("nylon", "harmony"),
             fill=("glock", "r:4 | r:3 e5:.5 a5:.5 | r:4 | r:3 b5:.5 g5:.5 | r:4 | r:4 | r:4 | r:2.5 e6:.5 c#6:.5 a5:.5 | r:4 | r:1 e5:.5 g5:.5 a5:.5 c6:.5 r:1 | c6:1 r:3")),
    ])

TUNES = [LANE, LAMBS, SHADOWS, HAY, ROBIN]
