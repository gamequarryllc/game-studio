// Shared fleece detail for the far look: soft lumps at three scales, used by
// the far fleece shader and by the near wool's base once its shells fade out,
// so both read as the same fleece.
#ifndef SHEARSIZE_FLEECE_NOISE
#define SHEARSIZE_FLEECE_NOISE

float FleeceHash3(float3 p)
{
    p = frac(p * 0.3183099 + 0.1);
    p *= 17.0;
    return frac(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float FleeceNoise3(float3 x)
{
    float3 i = floor(x), f = frac(x);
    f = f * f * (3.0 - 2.0 * f);
    return lerp(lerp(lerp(FleeceHash3(i + float3(0,0,0)), FleeceHash3(i + float3(1,0,0)), f.x),
                     lerp(FleeceHash3(i + float3(0,1,0)), FleeceHash3(i + float3(1,1,0)), f.x), f.y),
                lerp(lerp(FleeceHash3(i + float3(0,0,1)), FleeceHash3(i + float3(1,0,1)), f.x),
                     lerp(FleeceHash3(i + float3(0,1,1)), FleeceHash3(i + float3(1,1,1)), f.x), f.y), f.z);
}

// 0 in a crevice, 1 on top of a fleece block.
float FleeceLumps(float3 p)
{
    float blocks = 1.0 - abs(FleeceNoise3(p * 1.3) * 2.0 - 1.0);
    float small  = FleeceNoise3(p * 4.5 + 17.0);
    float broad  = FleeceNoise3(p * 0.35 + 3.0);
    return saturate(blocks * 0.6 + small * 0.22 + broad * 0.18);
}

// The same lumps seen from a distance: the 0.2-0.8 m blocks shrink below a pixel
// and must average out, or they read as leopard spots. What stays visible is the
// broad, soft unevenness of a fleece (a few metres across).
float FleeceLumpsAt(float3 p, float dist)
{
    float fine = 1.0 - smoothstep(14.0, 45.0, dist);
    float broad = FleeceNoise3(p * 0.35 + 3.0) * 0.6 + FleeceNoise3(p * 0.11 + 9.0) * 0.4;
    float farLook = 0.45 + 0.35 * broad;
    return lerp(farLook, FleeceLumps(p), fine);
}

// Bends a normal by the lumps' slope; fades with distance so it doesn't shimmer.
float3 FleeceNormal(float3 p, float3 n, float strength, float dist, out float lumps)
{
    float e = 0.05;
    lumps = FleeceLumpsAt(p, dist);
    e = lerp(0.05, 0.6, smoothstep(14.0, 45.0, dist)); // wider steps far away: slope of the broad lumps only
    float3 g = float3(FleeceLumpsAt(p + float3(e, 0, 0), dist), FleeceLumpsAt(p + float3(0, e, 0), dist), FleeceLumpsAt(p + float3(0, 0, e), dist)) - lumps;
    g /= e;
    g -= n * dot(g, n);
    // Near: fine lumps, faded so they don't shimmer. Far: the broad lumps' gentle
    // slopes, scaled up so the body keeps its relief instead of turning to plastic.
    float fade = lerp(1.0 / (1.0 + dist * 0.012), 40.0, smoothstep(14.0, 45.0, dist));
    return normalize(n - g * strength * 0.1 * fade);
}


// Tone of the fleece seen from afar, shared by FleeceFar and the near wool's base
// so they match: hollows between the broad lumps hold shadow and dirt.
float FleeceFarTone(float lumps, float dist)
{
    float far = smoothstep(14.0, 45.0, dist);
    return lerp(1.0, lerp(0.84, 1.06, smoothstep(0.45, 0.8, lumps)), far);
}

// ---- the fleece from afar: cauliflower ------------------------------------

float3 FleeceHash33(float3 p)
{
    p = frac(p * float3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return frac((p.xxy + p.yxx) * p.zyx);
}

// Rounded bumps with sharp creases between them (nearest of 8 jittered points).
// Returns 1 on top of a bump, 0 deep in a crease; g is its slope per metre.
float FleeceBillow(float3 p, float size, out float3 g)
{
    float3 q = p / size, b = floor(q - 0.5);
    float best = 9.0; float3 bd = 0;
    for (int k = 0; k < 8; k++)
    {
        float3 c = b + float3(k & 1, (k >> 1) & 1, (k >> 2) & 1);
        float3 d = q - (c + 0.5 + (FleeceHash33(c) - 0.5) * 0.7);
        float d2 = dot(d, d);
        if (d2 < best) { best = d2; bd = d; }
    }
    g = -2.0 * bd / (0.65 * size);
    return saturate(1.0 - best / 0.65);
}

// Lumps at 0.6, 2.5 and 9 m, each fading out before it shrinks to a few pixels.
// Bends the normal and returns the crevice tone: 1 on the lumps, 0.55 deep between.
float FleeceFarSurface(float3 p, inout float3 n, float dist)
{
    float w1 = 1.0 - smoothstep(50.0, 130.0, dist), w2 = 1.0 - smoothstep(220.0, 450.0, dist);
    // A slow warp, so the lumps do not sit on a grid.
    float3 q = p + (float3(FleeceNoise3(p * 0.8), FleeceNoise3(p * 0.8 + 21.0), FleeceNoise3(p * 0.8 + 57.0)) - 0.5) * 0.9;
    float3 g1 = 0, g2, g3;
    float3 calm = q; // the ragged edges below are for the small locks: on the big lumps they drew marble veins
    float h1 = 0, fibre = 0.5;
    [branch] if (w1 > 0.0) // most of the body is too far away to need the finest lumps
    {
        // Locks: they hang, so they are longer than wide, and ragged at the edges. Even
        // round cells here read as cobblestones.
        float3 ragged = float3(FleeceNoise3(p * 3.1), FleeceNoise3(p * 3.1 + 17.0), FleeceNoise3(p * 3.1 + 43.0)) - 0.5;
        q += ragged * 0.55 * w1;
        h1 = FleeceBillow(q * float3(1.0, 0.45, 1.0) + ragged.zxy * 0.35, 0.6, g1);
        // Fibres along the lock, bent by the same raggedness.
        float3 s = (p + ragged * 0.22) * float3(11.0, 2.4, 11.0);
        float fine = 1.0 - smoothstep(10.0, 34.0, dist);
        fibre = lerp(0.5, FleeceNoise3(s) * 0.6 + FleeceNoise3(s * 2.3 + 11.0) * 0.4, fine);
    }
    float h2 = FleeceBillow(calm + 7.3, 2.5, g2);
    float h3 = FleeceBillow(calm + 31.7, 9.0, g3);
    float3 g = g1 * 0.045 * w1 + g2 * 0.30 * w2 + g3 * 0.80;
    g -= n * dot(g, n);
    n = normalize(n - g);
    float c1 = lerp(0.25, (1.0 - smoothstep(0.0, 0.7, h1)) * 0.7, w1);
    float c2 = lerp(0.25, 1.0 - smoothstep(0.0, 0.85, h2), w2);
    float c3 = 1.0 - smoothstep(0.0, 0.8, h3);
    return (1.0 - 0.45 * saturate(0.45 * c1 + 0.42 * c2 + 0.26 * c3)) * lerp(0.72, 1.28, fibre);
}

// Weathering: broad dingy patches, 0 clean to 1 stained.
float FleeceMottle(float3 p)
{
    return 0.18 + 0.5 * smoothstep(0.25, 0.85, FleeceNoise3(p * 0.45 + 3.0) * 0.4 + FleeceNoise3(p * 0.13 + 9.0) * 0.6);
}

// Light on uncut fleece without shells. The locks shade each other, so a fleece
// returns far less light than a smooth wall of the same colour would.
// Used by FleeceFar and by the near wool's base, so the two cannot drift apart.
#define FLEECE_SELF_SHADE 0.42
float3 FleeceFarLit(float3 albedo, float3 n, float3 V, float3 lightDir, float3 light, float3 ambient, float crevice)
{
    float wrapped = saturate((dot(n, lightDir) + 0.5) / 1.5);
    float rim = pow(1.0 - saturate(dot(n, V)), 3.0);
    float back = pow(saturate(dot(V, -lightDir)), 3.0) * 0.25;
    float3 col = albedo * (light * (wrapped + back) + ambient) * FLEECE_SELF_SHADE * crevice;
    return col + albedo * light * rim * wrapped * 0.22; // soft sun-tinted edge
}

// Cloud shadows (art direction v1, section 3): 60-120 m patches drifting at 3 m/s
// across fleece and meadow, the cheapest "this is a mountain" cue there is.
// 1 in sun, down to 0.45 under a cloud.
float CloudShadow(float3 p)
{
    float2 q = p.xz + float2(_Time.y * 3.0, _Time.y * 1.2);
    float n = FleeceNoise3(float3(q * 0.009, 0.0)) * 0.65 + FleeceNoise3(float3(q * 0.023, 5.0)) * 0.35;
    return lerp(1.0, 0.45, smoothstep(0.52, 0.68, n));
}

#endif
