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

// Bends a normal by the lumps' slope; fades with distance so it doesn't shimmer.
float3 FleeceNormal(float3 p, float3 n, float strength, float dist, out float lumps)
{
    float e = 0.05;
    lumps = FleeceLumps(p);
    float3 g = float3(FleeceLumps(p + float3(e, 0, 0)), FleeceLumps(p + float3(0, e, 0)), FleeceLumps(p + float3(0, 0, e))) - lumps;
    g /= e;
    g -= n * dot(g, n);
    float fade = 1.0 / (1.0 + dist * 0.012);
    return normalize(n - g * strength * 0.1 * fade);
}

#endif
