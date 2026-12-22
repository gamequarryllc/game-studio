// Shared noise, the cloud shadows and the haze. The look of the fleece itself is in Fleece.hlsl.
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

float3 _SkySunDir; // toward the sun, set by WorldBuilder (the ambient bake has no main light)

// Cloud shadows (art direction v1, section 3): soft patches 30-100 m across drifting over
// fleece and meadow, the cheapest "this is a mountain" cue there is. World/Life.cs makes the
// tiling map and moves it; with no Life the strength is 0 and there are none.
TEXTURE2D(_CloudMap);
float4 _CloudDrift;  // xy metres drifted, z 1 / size of the map, w how much a cloud darkens the sun
float CloudShadow(float3 p)
{
    float2 q = p.xz - _SkySunDir.xz * (p.y / max(_SkySunDir.y, 0.1)); // slide along the sunbeam to the ground
    float cloud = SAMPLE_TEXTURE2D_LOD(_CloudMap, sampler_LinearRepeat, (q - _CloudDrift.xy) * _CloudDrift.z, 0).r;
    return 1.0 - _CloudDrift.w * cloud;
}

// The colour of the air along a view direction: cool away from the sun, gold toward it.
float3 HazeColor(float3 dir)
{
    float s = dot(dir, _SkySunDir) * 0.5 + 0.5;
    s *= s;
    return lerp(float3(0.56, 0.68, 0.77), float3(1.12, 0.80, 0.50), s * s) * 0.92;
}

// Evening haze (critique v2, light): thin air everywhere, and a layer that pools below about
// 15 m. Replaces URP's fog in our own shaders; analytic, so it costs one exp more.
#define HAZE_LAYER 7.0
// rgb the colour of the air between here and p, a how much of it there is.
float4 HazeAt(float3 p)
{
    float3 v = p - _WorldSpaceCameraPos;
    float dist = max(length(v), 1e-3);
    float k = v.y / HAZE_LAYER;
    float through = abs(k) < 1e-3 ? 1.0 : (1.0 - exp(-k)) / k;       // mean density along the ray
    float pooled = 0.0021 * exp(-max(_WorldSpaceCameraPos.y, 0.0) / HAZE_LAYER) * through * max(dist - 18.0, 0.0);
    float amount = min(1.0 - exp(-pooled - 0.00040 * dist), 0.93);
    return float4(HazeColor(v / dist), amount);
}

float3 Haze(float3 col, float3 p)
{
    float4 air = HazeAt(p);
    return lerp(col, air.rgb, air.a);
}

#endif
