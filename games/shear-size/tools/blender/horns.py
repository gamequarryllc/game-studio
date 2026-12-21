"""Spiral horns for the sleeping sheep's head (Valais Blacknose: both ewes and rams carry
them). The curl is the strongest "sheep" cue in silhouette, from the meadow and on the icon.

Run headless:  python3 horns.py <out-dir>
Writes Horns.bytes in world metres, rooted at the poll in head.py's frame. Each horn rises,
curls back and down past the ear and turns forward by the cheek, tightening as it goes,
with growth ridges every few metres. Vertex colour RGB is the albedo (sRGB), A roughness.
"""
import math, os, sys
import bpy
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from props import Builder
import head as H

HORN = (0.56, 0.50, 0.41, 0.6)
RIDGE = (0.42, 0.37, 0.30, 0.7)
TIP = (0.25, 0.22, 0.19, 0.5)


def horn(b, side):
    root = H.at(4.0, side * 7.0, 19.5)
    r0 = 6.0
    steps = 70
    for i in range(steps + 1):
        t = i / steps
        theta = t * 1.9 * math.pi
        rad = r0 * (1.0 - 0.5 * t)
        centre = root - H.U * r0
        p = centre + (H.U * math.cos(theta) + H.UP * math.sin(theta)) * rad + H.S * side * (7.0 * t)
        thick = 2.6 * (1.0 - 0.85 * t) + 0.25
        colour = TIP if t > 0.9 else (RIDGE if i % 6 == 0 else HORN)
        b.ellipsoid(p, (thick, thick, thick), colour, segs=10, rings=6)


def main(out):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    b = Builder()
    horn(b, 1); horn(b, -1)
    b.write(os.path.join(out, "Horns.bytes"), flat=False)


if __name__ == "__main__":
    main(sys.argv[-1] if os.path.isdir(sys.argv[-1]) else "/tmp")
