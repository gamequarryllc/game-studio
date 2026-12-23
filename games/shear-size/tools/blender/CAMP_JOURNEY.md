# Camp journey: the models, and how they go together

Notes for whoever wires the camp's models into Unity. Numbers are in each model's own axes
as the scripts print them: Blender (X, Y, Z) with Z up. In Unity that is (x, z, y): a
script's "y" is Unity's z, a script's "z" is Unity's y (height).

## Lorry and baler tiers

Three looks each for "Bigger truck" and "Baler press". Which upgrade level shows which is
the game's choice; the models only need the order.

| Tier | Lorry | Baler |
|---|---|---|
| 1 | `LorrySmall` (lorry.py, exists) | `Baler` + `PressRam`: the wooden hand press (press.py, woolline.py, exists) |
| 2 | `LorryLong` (lorry.py, exists) | `Baler2` + `Baler2Ram`: steel screw press with an engine (balers.py, new) |
| 3 | `SemiTractor` + `SemiTrailer` (semi.py, new) | `Baler3` + `Baler3Ram`: horizontal hydraulic baler (balers.py, new) |

Rebuild: `python3 semi.py <dir>` and `python3 balers.py <dir>` (both print what is below).
Previews: `python3 tiers_render.py <models-dir> <out-dir> [shot ...]`; `CHECK=1` shows any
back face the camera can see in magenta.

### The semi (semi.py) — Materials/Lorry

A forward-control tractor of about 1960 in faded maroon and a tandem flatbed trailer.
Same axes as the lorries: x forward, y left (Unity z), z up, wheels standing on z = 0.

| Mesh | Triangles | What it is | Origin |
|---|---|---|---|
| `SemiTractor` | 7,740 | cab, radiator, bumper, wings, frame, tanks, fifth wheel, spare and guard | as the lorries: front axle at x = 1.70 |
| `SemiTrailer` | 5,802 | beams, oak deck, headboard, legs, wings, spare, folded sheet | on the ground under the king pin |
| `SemiWheelF` | 691 | one front wheel, left side | middle of the axle's end, axle along y |
| `SemiWheelR` | 852 | one rear pair, left side | the same |

15,085 triangles in the four meshes; 20,036 on screen with two front wheels and six pairs.
The load is lorry.py's `Bale`.

Putting it together (script axes):

- **Tractor wheels**: front axle (1.70, ±0.90, 0.497) with `SemiWheelF`; rear axle
  (−1.10, ±0.80, 0.497) with `SemiWheelR`. The right side is the same mesh turned 180°
  about the vertical, as for the lorries. Tyre radius 0.512, rolling radius 0.497 (the
  lorries: 0.432), so `Axle`, `WheelR`, `FrontOut` 0.90 and `RearOut` 0.80 are per build.
- **Trailer**: a child of the tractor at (−0.85, 0, 0), the fifth wheel. It turns about its
  own origin's vertical, so articulation is one yaw on that transform. The fifth wheel's
  top is at height 1.10. Trailer swing is clear of the cab and the spare to at least 60°.
- **Trailer wheels**: `SemiWheelR` at (−3.80, ±0.80, 0.497) and (−5.05, ±0.80, 0.497) in
  the trailer's axes (−4.65 and −5.90 in the tractor's when straight).
- **Bed**: floor at 1.42 (the lorries: 1.03). Deck from x = −5.60 to 1.05 in the trailer's
  axes; 1.03 half width between the chock rails, 1.10 over all. The headboard stands to
  2.68. A folded sheet and a rope lie against the headboard back to x = 0.62.
- **Bales**: eight to a row, at x = 0.20, −0.55, −1.30, −2.05, −2.80, −3.55, −4.30, −5.05
  in the trailer's axes (pitch 0.75 as before), layers 0.68 apart from z = 1.42. As a
  `Build`: `Floor = 1.42`, `FirstBale = 0.20` when the bales are the trailer's children,
  or −0.65 if kept in the tractor's axes with the rig straight. Three layers reach 3.46.
- **Lengths** (tractor axes, straight): front 2.71, frame tail −1.92, trailer tail −6.45.
  Width 2.30, height 2.81 at the firm's board. `Front0` 2.71, `Tail` −6.45.
- **Lamps and smoke**: headlamps (2.42, ±0.575, 1.02); tractor tail lamps
  (−1.965, ±0.74, 0.80); trailer tail lamps (−5.645, ±0.86, 1.25) in the trailer's axes;
  exhaust (−0.36, −1.04, 0.47), low on the right before the driving wheels.
- **Landing legs** are modelled wound up (wheels 0.19 above the ground) at x = −1.62 of
  the trailer; there is no separate part for them.

Things the shader and code assume about the lorries that differ here:

- **Cab glass**: the cab is lorry.py's own cab moved by (1.35, 0, 0.52). `Lorry.shader`'s
  `Interior()` has the cab's inside at fixed places in the lorry's axes, so for the tractor
  the point it is given needs that offset taken off first (a material property, 0 for the
  lorries). Without it the glass is still dark glass, but the seat, wheel and daylight
  through the far windows sit in the wrong place.
- The shader's "roof only fades" test is at heights 1.84 to 1.92 of the lorry: the same
  offset moves it to the tractor's roof.
- `WoolYard.AxleFromTail` (1.07) is the lorries' bed end behind the rear axle. On the
  trailer the bed ends 0.55 behind the last axle and 1.80 behind the first.
- The route follows the rear axle. For the semi the simple way is to drive the tractor as
  a lorry (wheelbase 2.80) and let the trailer's axle group (midpoint 4.425 behind the
  king pin) trail the king pin's path.
- Mud and paint: `_Lift` for the wheels is 0.497.

### Baler tier 2: the screw press (balers.py) — Materials/Prop

A riveted steel chamber between two channel columns; the platen hangs on a screw through
the crosshead, turned by a flat belt from a hopper-cooled stationary engine on the same
skids. Green enamel, rusted.

Axes for both new balers: the "Baler" transform's own, the place WoolLine already uses
(`WoolYard.Press` with `PressTurn`). Origin on the ground where the wool falls in; +y
(Unity +z) the way the belt travels, so the belt arrives from −y; −x toward the dock; z up.
Unlike `Baler`, these are not modelled at world coordinates: no `PressFrom` offset.

| Mesh | Triangles | Bounds (x, y, z) |
|---|---|---|
| `Baler2` | 5,145 | −0.66 to 1.31, −0.47 to 0.58, 0 to 3.28 |
| `Baler2Ram` | 392 | ±0.365, ±0.315, 0 to 2.22 |

- **Chamber**: ±0.39 by ±0.34, floor at 0.22, flared rim at 1.63 (`WoolYard.PressTop`
  is unchanged). The door is in front (+y), 0.27 to 1.00 high: the bale leaves there, as
  from the wooden press, at about (0, 0.46, 0.30).
- **Ram** (`Baler2Ram`): origin in the middle of the platen's underside, the screw
  standing 2.22 above it. It slides on z only, from (0, 0, 1.50) open to (0, 0, 0.72)
  pressed. No rope: `RamRope` is not wanted for this tier. The crosshead's underside is at
  2.66; at the top of its stroke the screw's end is at 3.72.
- **Engine**: on a braced shelf on the +x column, crankshaft at (0.98, 0.12, 1.74) along y: the
  ground behind the press belongs to the wool round the hoof. The belt runs in the plane
  y = 0.50 up to the pulley at (0.19, 0.50, 2.98). Belt, flywheels and pulleys are part of
  `Baler2` and do not turn.
- **Clear of**: the elevator (nothing behind y = −0.48) and the dock (nothing past
  x = −0.66; the dock starts at −1.10).

### Baler tier 3: the hydraulic baler (balers.py) — Materials/Prop

A horizontal baler in works blue: ribbed plate chamber under a grey feed hopper, a yellow
platen drawn along the floor by a hydraulic cylinder on either side, a guillotine door
standing raised at the dock end, the power pack and a control box in front. It is short
because wool grows 0.70 behind the middle of the press (`YardRoomTests` measures it).

| Mesh | Triangles | Bounds (x, y, z) |
|---|---|---|
| `Baler3` | 5,820 | −1.10 to 0.74, −1.05 to 1.64, 0 to 2.15 |
| `Baler3Ram` | 509 | −0.66 to 0.15, ±0.95, 0 to 0.69 |

The body is written 0.42 nearer the dock than the script models it (`nearer` in `TIERS`,
`Nearer` in `WoolLine`). In the yard's axes:

- **Hopper**: throat x −0.88 to 0.45, y ±0.69, at 1.14; its rim is 1.50 high under the belt
  and rises to 1.86 at the backboard in front.
- **Chamber**: floor at 0.36, walls to 1.10, inside ±0.68 wide. The door end is at x = −0.92,
  against the dock: no chute.
- **Ram** (`Baler3Ram`): origin on the chamber floor under the middle of the platen's face,
  which looks toward −x. It slides on x only, from (0.50, 0, 0.36) open to (−0.20, 0, 0.36)
  pressed. Its ears run in slots in the walls and carry the piston rods, which stay in the
  cylinders' glands over the whole stroke.
- **Power pack** at (0.10, 1.36), **control box** at (−0.70, 1.19).

Both balers:

- **Grain**: Materials/Prop draws sawn timber's grain. These are steel: give their
  renderers a property block with `_Grain` about 0.12, as the horns have.
- **Wool in the press** (`WoolInThePress`): tier 2 can keep the wooden press's place and
  size. Tier 3 wants it on the floor ahead of the ram, between x = −0.45 and the ram's
  face, 0.36 to 1.0 high.
- Occlusion is baked into the vertex colours with the ram away, as for the wooden press.
