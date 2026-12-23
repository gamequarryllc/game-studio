// The one look of uncut fleece, near and far: used by the cuttable wool, the far body,
// the outline fringe and the wool on the head, so they cannot drift apart.
// Needs Core.hlsl and Lighting.hlsl. Textures: tools/blender/fleece.py.
#ifndef SHEARSIZE_FLEECE
#define SHEARSIZE_FLEECE

float4 _FleeceTipG, _FleeceDeepG, _FleeceCutG; // linear colours, set by WorldBuilder from the Fleece material
TEXTURE2D(_FleeceLocks); SAMPLER(sampler_FleeceLocks); // RG slope, B height, A tone
TEXTURE2D(_FleeceShade); SAMPLER(sampler_FleeceShade); // hollows between the big lumps, baked over the whole sheep
float4 _FleeceShadeRect; // x0, z0, 1/width, 1/depth

// What is left on a nearly finished part shines gold, so it can be found from across the farm (Leftovers.cs).
// Shorn wool is nearly white, so added light would be lost on it: the wool is tinted, with a soft halo on
// the bare ground round it, slowly swelling and fading. 0.5 m cells. R: how strongly the part glows, G: the halo.
TEXTURE2D(_WoolGlow); SAMPLER(sampler_WoolGlow);
float4 _WoolGlowRect; // x0, z0, 1/width, 1/depth
float3 FleeceGlow(float3 col, float3 p, float left, float3 n, float3 V)
{
    float2 g = SAMPLE_TEXTURE2D_LOD(_WoolGlow, sampler_WoolGlow, (p.xz - _WoolGlowRect.xy) * _WoolGlowRect.zw, 0).rg;
    float edge = 1.0 - saturate(dot(n, V));
    float k = max(g.r * left, g.g * 0.38) * (0.80 + 0.20 * sin(_Time.y * 2.2));
    return lerp(col, col * float3(1.02, 0.56, 0.16) + float3(0.30, 0.13, 0.015) * (0.6 + edge * edge), k * 0.85);
}

// Wool this close to the eye fades out in a fine dither, so the inside of the fleece never fills the
// view. The player is kept out of it (PlayerController); this is for whatever slips through.
void FadeByEye(float3 p, float2 pixel) { clip(distance(p, _WorldSpaceCameraPos) - lerp(0.35, 0.60, InterleavedGradientNoise(pixel, 0))); }

// Metres to the line where the leg's wool ends on the hair of the hoof (HoofWool.cs), on the skin (x) and on the
// uncut fleece (y); 9 away from there.
TEXTURE2D(_HoofHair); SAMPLER(sampler_HoofHair);
float4 _HoofHairRect; // x0, z0, 1/width, 1/depth
float2 HoofHair(float3 p)
{
    float2 uv = (p.xz - _HoofHairRect.xy) * _HoofHairRect.zw, e = abs(uv - 0.5);
    [branch] if (max(e.x, e.y) >= 0.49 || _HoofHairRect.z <= 0.0) return 9.0;
    return SAMPLE_TEXTURE2D_LOD(_HoofHair, sampler_HoofHair, uv, 0).rg * 2.55;
}
// The dark hair of the leg grows up between the wool, thinning out over `band` metres from `most` of it at the line:
// 0 none, 1 all hair. Single hairs near by, their average from afar.
float HairAmong(float3 p, float to, float band, float most, float dist)
{
    float patchy = FleeceNoise3(p * 1.7 + 4.0) * 0.65 + FleeceNoise3(p * 5.1) * 0.35 - 0.5;
    float share = most * (1.0 - smoothstep(0.0, 1.0, to / band + patchy * 1.1 * saturate(to / band * 2.0 + 0.25)));
    const float3 lie = float3(0.93, -0.355, -0.097);
    float3 q = p - float3(111, 2, 45); q -= lie * dot(q, lie) * 0.92;
    float fine = 1.0 - smoothstep(3.5, 9.0, dist), coarse = smoothstep(9.0, 20.0, dist); // only what a pixel can hold
    float hairs = lerp(FleeceNoise3(q * 34.0), FleeceNoise3(q * (dist < 9.0 ? 85.0 : 12.0)), max(0.65 * fine, coarse));
    float one = smoothstep(-0.16, 0.16, (share - 0.5) * 0.9 - (hairs - 0.5) * 1.25) * smoothstep(0.03, 0.16, share) * lerp(0.75, 1.0, frac(hairs * 7.0));
    return lerp(share, one, 1.0 - smoothstep(22.0, 50.0, dist));
}
#define HOOF_HAIR float3(0.0110, 0.0100, 0.0105)

#define FLEECE_TILE 0.64 // metres of wool in one tile of locks, close up

struct FleeceDetail
{
    float3 slope; // world-space gradient of the detail height
    float height; // 0 between locks, 1 on top
    float tone;   // -1..1, per lock and along the fibres
};

// Sharp triplanar weights: locks hang down steep sides instead of smearing.
float3 FleeceWeights(float3 n)
{
    float3 w = n * n; w *= w;
    return w / (w.x + w.y + w.z);
}

// One plane is enough almost everywhere, so the others are sampled only where they count.
// Explicit gradients keep that legal inside a branch.
FleeceDetail FleeceSample(float3 p, float3 dx, float3 dy, float3 w, float tile)
{
    float3 q = p / tile; dx /= tile; dy /= tile;
    w = max(w - 0.06, 0.0); w /= w.x + w.y + w.z;
    float4 t; float2 s;
    FleeceDetail d = (FleeceDetail)0;
    [branch] if (w.y > 0.0)
    {
        t = SAMPLE_TEXTURE2D_GRAD(_FleeceLocks, sampler_FleeceLocks, q.xz, dx.xz, dy.xz); s = (t.rg - 0.5) * 5.0 * w.y;
        d.slope += float3(s.x, 0, s.y); d.height += t.b * w.y; d.tone += t.a * w.y;
    }
    [branch] if (w.x > 0.0)
    {
        t = SAMPLE_TEXTURE2D_GRAD(_FleeceLocks, sampler_FleeceLocks, q.zy + 0.37, dx.zy, dy.zy); s = (t.rg - 0.5) * 5.0 * w.x;
        d.slope += float3(0, s.y, s.x); d.height += t.b * w.x; d.tone += t.a * w.x;
    }
    [branch] if (w.z > 0.0)
    {
        t = SAMPLE_TEXTURE2D_GRAD(_FleeceLocks, sampler_FleeceLocks, q.xy + 0.71, dx.xy, dy.xy); s = (t.rg - 0.5) * 5.0 * w.z;
        d.slope += float3(s.x, s.y, 0); d.height += t.b * w.z; d.tone += t.a * w.z;
    }
    d.tone = d.tone * 2.0 - 1.0;
    return d;
}

float FleeceShade(float3 p)
{
    return SAMPLE_TEXTURE2D_LOD(_FleeceShade, sampler_FleeceShade, (p.xz - _FleeceShadeRect.xy) * _FleeceShadeRect.zw, 0).r;
}

// The locks where there are no shells: the same pattern, given depth by looking a little way
// down between the locks, and swelling with distance so a clump never shrinks to grain.
#define FLEECE_FAR_TILE 1.7
FleeceDetail FleeceDeep(float3 p, float3 dx, float3 dy, float3 w, float3 n, float3 V, float tile, float depth)
{
    float3 along = (V - n * dot(n, V)) / max(dot(n, V), 0.35);
    float h = FleeceSample(p, dx, dy, w, tile).height;
    return FleeceSample(p - along * (1.0 - h) * depth, dx, dy, w, tile);
}
FleeceDetail FleeceLocks(float3 p, float3 dx, float3 dy, float3 w, float3 n, float3 V, float dist, float4 slow)
{
    float c = smoothstep(5.0, 16.0, dist);
    FleeceDetail a = (FleeceDetail)0, b = (FleeceDetail)0;
    [branch] if (c < 1.0) a = FleeceDeep(p, dx, dy, w, n, V, FLEECE_TILE, 0.05);
    [branch] if (c > 0.0) b = FleeceDeep(p + 0.29 + slow.xyz * 0.6, dx, dy, w, n, V, FLEECE_FAR_TILE, 0.11);
    a.slope = lerp(a.slope, b.slope, c); a.height = lerp(a.height, b.height, c); a.tone = lerp(a.tone, b.tone, c);
    return a;
}

// The two things about the fleece that change only over metres. The vertex shaders work them out,
// since a pixel's share of five noises cost more than the rest of the wool. `slow` below is this:
// xyz how far the tufts are pushed about (up to 2 m, so the tile never lines up in rows), w the broad patches.
float4 FleeceSlow(float3 p)
{
    return float4((float3(FleeceNoise3(p * 0.11), FleeceNoise3(p * 0.11 + 31.0), FleeceNoise3(p * 0.11 + 67.0)) - 0.5) * 4.0,
        FleeceNoise3(p * 0.45 + 3.0) * 0.4 + FleeceNoise3(p * 0.13 + 9.0) * 0.6);
}

// Bends the normal over locks and tufts of locks (the clumps are in the mesh). `locks` is the
// close-up sample (the caller has it already for the shells). Returns how open each
// point is to the light, 0..1; tone gets the uneven brightness.
float FleeceSurface(float3 p, float3 dx, float3 dy, inout float3 n, float dist, float3 w, FleeceDetail locks, float4 slow, out float tone)
{
    float3 q = p + slow.xyz;
    FleeceDetail tufts = FleeceSample(q + 0.13, dx * 1.6, dy * 1.6, w, 3.1);
    float near = 1.0 - smoothstep(24.0, 60.0, dist), away = smoothstep(1.3, 3.6, dist) * near;
    float mid = 1.0 - 0.6 * smoothstep(60.0, 220.0, dist);
    float3 g = locks.slope * lerp(0.42, 0.62, away) * near + tufts.slope * lerp(0.58, 0.24, away) * mid; // big swirls alone look like stucco
    g -= n * dot(g, n);
    n = normalize(n - g);
    float open = lerp(1.0, lerp(0.68, 1.06, smoothstep(0.10, 0.80, locks.height)), near * 0.9);
    open *= lerp(1.0, lerp(0.62, 1.16, smoothstep(0.15, 0.75, locks.height)), away); // dark partings, bright tips
    open *= lerp(lerp(0.74, 0.86, away), 1.10, smoothstep(0.15, 0.80, tufts.height));
    tone = locks.tone * 0.16 * near + tufts.tone * 0.10 * mid;
    return open;
}

// Weathered wool: broad dingy patches, a little uneven from lock to lock.
float3 FleeceColor(float4 slow, float tone)
{
    float stain = 0.10 + 0.45 * smoothstep(0.25, 0.85, slow.w);
    return lerp(_FleeceTipG.rgb, _FleeceDeepG.rgb, stain) * (1.0 + tone);
}

// Light in wool: it wraps round, glows at the edge that faces the sun, and shines
// through when the sun is behind it. `open` darkens hollows, sun and sky alike.
// Fresh-cut wool in full sun: a soft shoulder, so the brightest fibres settle at a warm cream
// (about #EDE3CF on screen) with their detail kept, and stay under the bloom.
float3 FleeceCream(float3 col, float fresh, float expose)
{
    const float3 top = float3(1.02, 0.91, 0.74);
    float3 x = col * expose / top;
    float3 soft = x < 0.6 ? x : 0.6 + 0.4 * (1.0 - exp((0.6 - x) / 0.4));
    return lerp(col, soft * top, fresh);
}

float3 FleeceLit(float3 albedo, float3 n, float3 V, float3 lightDir, float3 light, float3 ambient, float open)
{
    float ndl = dot(n, lightDir);
    float wrapped = saturate((ndl + 0.45) / 1.45); wrapped *= lerp(wrapped, 1.0, 0.55);
    float edge = 1.0 - saturate(dot(n, V));
    float rim = edge * edge * edge * saturate(ndl * 0.6 + 0.5);
    float back = pow(saturate(dot(V, -lightDir)), 3.0) * edge * 0.5;
    float3 col = albedo * (light * wrapped + ambient) * 0.42 * open;
    return col + albedo * light * float3(1.08, 0.96, 0.78) * (rim * 0.34 + back * 0.4) * lerp(0.5, 1.0, open);
}
#endif
