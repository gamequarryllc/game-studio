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
