# The wool journey: models and how they move

Pile -> belt -> press -> crane -> lorry. These are the models only; nothing in Unity uses them yet.
Built by `journey.py` (all but the lorries) and `lorry.py --big` / `--empty`. `journey_render.py
<models> <out> [--big]` stands them in the camp and renders them: its `PLACE` and `assemble()` are
a working example of the layout and the parenting below.

- All in `Assets/Resources/Models/`, loaded with `MeshBytes.Load("Models/<name>")`.
- Unlike the rest of the camp, each part is in **its own axes with its pivot at the origin**. Axes
  below are Unity's (y up). "Forward" is +z.
- Materials: `Plastic` for steel and rubber, `Prop` where it says timber, `Plastic` with `_Weave` 1
  for the bale (as `CampSacks`). The lorries take `Lorry`.
- New solid things need adding to `WorldBuilder.SolidModels` or `Solids.Add` once they are placed.

## Elevator (belt conveyor), 5,658 triangles as drawn

Origin: on the ground under the tail drum. The belt climbs along +z at 24.5 degrees. 1.4 m wide over
the wheels, 4.8 m long, 2.2 m high. The hopper rim is 1.0 to 1.1 m up; the spout lets go at
(0, 1.6, 4.05).

| Mesh | Tris | Pivot, in the frame's axes | Moves |
| --- | --- | --- | --- |
| `ConveyorFrame` | 4,294 | origin | no. Rails, hopper, spout, wheels, engine, vee belt |
| `ConveyorBelt` | 640 | origin | no. Its wear runs lengthwise, so it need not scroll |
| `ConveyorCleat` | 20 | on the belt's face | 20 copies go round the belt; this is what shows it running |
| `ConveyorPulley` | 324 | (0.375, 2.017, 3.549), axis x | spins with the belt |

A cleat's place after d metres round the belt is `journey.belt_point(d)`: tail drum axis
T = (0, 0.40, 0), head H = (0, 2.017, 3.549), along a = (0, 0.4147, 0.9100), normal
n = (0, 0.9100, -0.4147), radius r = 0.068, run L = 3.90, round trip 2L + 2*pi*r = 8.227 m, so a
cleat every 0.4114 m. Top run: T + a*d + n*r. Then a half turn about H, back along the underside,
a half turn about T. The cleat's local y is the belt's normal and its z the way it travels.
Wool should ride between cleats on the top run and drop off at H.

## Crane (hand-winch pillar crane with a lattice jib), 4,838 triangles

Origin: on the ground on the slewing axis. The base is 2.6 m across, the mast head 4.8 m up. The
hook's reach is fixed at **3.28 m**: the jib does not luff (its stays and knee brace are rigid).

| Mesh | Tris | Parent and pivot | Moves |
| --- | --- | --- | --- |
| `CraneBase` | 968 | origin. Timber: `Prop` | no |
| `CraneMast` | 1,758 | origin, same as the base | **slews**: turn about y. Carries the winch |
| `CraneJib` | 1,408 | child of the mast at (0, 2.90, 0.17), the foot pin | none: it goes round with the mast |
| `CraneRope` | 40 | child of the mast at (0, 4.1175, 3.2798), where the rope leaves the tip | scale y = length of the fall |
| `CraneHook` | 464 | world, at the rope's lower end; origin is the top of its eye | rises and falls, may swing and turn |
| `CraneSling` | 200 | same transform as the hook | show only while a bale is on |
| `WoolBale` | | at (0, -1.40, 0) from the hook, turned with it | hangs by its two twine bands |

At rest the jib points along the mast's +z. The hook's saddle is 0.40 m under its origin, so with
the sling a hanging bale's base is 1.40 m under the hook's origin. With 0.15 m of rope out that
base is 2.57 m up: enough to set down a second tier (base at 1.745 m) and just to clear one. The
winch crank is part of the mast and does not turn.

## `WoolBale`, 1,236 triangles

Origin under its middle; it lies along z. About 0.8 m wide, 0.75 high and 1.35 long (stack pitch:
0.75 along a bed, 0.715 up). Hessian, two bands of blue twine at z = -0.30 and +0.30, sewn caps, WUL on the +z end.
`press.py` had no finished bale, so this follows the ones roped on `Truck`. It has a flat bottom
and can be lifted.

## `LoadingRamp`, 1,880 triangles (timber: `Prop`)

Origin: on the ground under the middle of the deck edge that meets the lorry; that edge runs along
x. Deck 1.9 x 1.35 m at 1.02 m (the lorry's floor is 1.03), ramp 1.15 m wide coming up to the
deck's -x end over 2.55 m (20 degrees). Footprint x -3.6 to 1.0, z 0 to 1.5. Does not move. Bales
go up the ramp, across the deck and off its z = 0 edge onto the bed.

## Lorries (`Lorry` material)

| Mesh | Tris | What |
| --- | --- | --- |
| `Truck` | 12,478 | unchanged: three bales roped on |
| `TruckEmpty` | 10,720 | the same lorry, bed empty, **near side let down** so that bales can be shoved on |
| `TruckBig` | 13,258 | six-wheeler: same cab, bed 3.87 m (was 2.39 m) on two rear axles, sides up, empty |

- Like `Truck`, both are modelled in place in world metres at `lorry.AT`, turned `lorry.YAW`.
  Lorry axes: x forward, y to its left (the camp side), z up.
- `TruckBig` grows backwards from the cab. Move its object `lorry.BIG_SHIFT` = 1.48 m forward,
  that is by (1.391, 0, -0.506) in the world, and its tail is where the short lorry's was.
- Bale places, in lorry axes (x, y, base height, yaw): `lorry.SLOTS` (3) and `lorry.BIG_SLOTS`
  (5 on the floor, then 4 on top). A bale's long side goes across the bed.
- **Driving off needs a shader change.** `Lorry.shader` works out its weathering and the cab's
  inside from the world position, so both would stay behind when the object moves. Use the object
  position for `l` and turn the view ray the same way; that also makes `BIG_SHIFT` work.
- The wheels are part of the body and do not turn.

## A layout that fits (as rendered)

World x, z, and the turn about the up axis as Blender has it (anticlockwise seen from above; Unity's
y rotation is the negative).

- Elevator: origin (119.25, 46.75), no turn. The spout ends over the back of the press.
- Crane: (121.2, 48.0), base turned 45 degrees. From there the hook swings over the bed of either
  lorry; where it picks up is the laptop's choice, anywhere 3.28 m from the mast.
- Ramp: origin 1.15 m behind the cab end of the bed and 1.175 m out from the lorry's centre line,
  turned as the lorry (-20 degrees): world (124.82, 48.00). Its foot points at the signpost.
