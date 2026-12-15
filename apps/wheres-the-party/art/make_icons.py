# Draws the app icon, splash marks and favicon: three rounded heat bars rising
# left to right (sea-green, amber, coral) on deep navy, the tallest with a
# small notch like a map pin's point. Run: python3 art/make_icons.py
from PIL import Image, ImageDraw

NAVY = (20, 33, 61)
SAND = (246, 241, 231)
NIGHT = (13, 20, 38)
BARS = [(44, 140, 126), (233, 150, 43), (226, 80, 47)]


def bars(draw, x0, base, w, gap, heights, r):
    for i, (h, col) in enumerate(zip(heights, BARS)):
        x = x0 + i * (w + gap)
        draw.rounded_rectangle([x, base - h, x + w, base], radius=r, fill=col)
    # the pin point under the tallest bar
    x = x0 + 2 * (w + gap)
    draw.polygon([(x + w * 0.18, base - 2), (x + w * 0.82, base - 2), (x + w / 2, base + w * 0.42)], fill=BARS[2])


def icon(path, size, bg):
    img = Image.new('RGB', (size, size), bg)
    d = ImageDraw.Draw(img)
    s = size / 1024
    bars(d, 262 * s, 742 * s, 140 * s, 50 * s, [210 * s, 330 * s, 470 * s], 34 * s)
    img.save(path)


def mark(path, bg):
    size = 400
    img = Image.new('RGBA', (size, size), bg + (0,))
    d = ImageDraw.Draw(img)
    bars(d, 92, 300, 56, 20, [84, 132, 188], 14)
    img.save(path)


icon('assets/images/icon.png', 1024, NAVY)
icon('assets/images/favicon.png', 48, NAVY)
mark('assets/images/splash-icon.png', SAND)
mark('assets/images/splash-icon-dark.png', NIGHT)
