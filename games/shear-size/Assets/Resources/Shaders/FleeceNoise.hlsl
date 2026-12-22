// Shared noise and the cloud shadows. The look of the fleece itself is in Fleece.hlsl.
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
