// The one look of uncut fleece, near and far: used by the cuttable wool, the far body,
// the outline fringe and the wool on the head, so they cannot drift apart.
// Needs Core.hlsl and Lighting.hlsl. Textures: tools/blender/fleece.py.
#ifndef SHEARSIZE_FLEECE
#define SHEARSIZE_FLEECE

float4 _FleeceTipG, _FleeceDeepG, _FleeceCutG; // linear colours, set by WorldBuilder from the Fleece material
TEXTURE2D(_FleeceLocks); SAMPLER(sampler_FleeceLocks); // RG slope, B height, A tone
TEXTURE2D(_FleeceShade); SAMPLER(sampler_FleeceShade); // hollows between the big lumps, baked over the whole sheep
float4 _FleeceShadeRect; // x0, z0, 1/width, 1/depth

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
    float near = 1.0 - smoothstep(9.0, 30.0, dist);
    float mid = 1.0 - 0.6 * smoothstep(60.0, 220.0, dist);
    float3 g = locks.slope * 0.42 * near + tufts.slope * 0.58 * mid;
    g -= n * dot(g, n);
    n = normalize(n - g);
    float open = lerp(1.0, lerp(0.68, 1.06, smoothstep(0.10, 0.80, locks.height)), near * 0.9);
    open *= lerp(0.74, 1.10, smoothstep(0.15, 0.80, tufts.height));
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
