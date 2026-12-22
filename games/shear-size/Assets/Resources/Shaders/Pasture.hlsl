#ifndef SHEAR_PASTURE_INCLUDED
#define SHEAR_PASTURE_INCLUDED
// What grows where in the meadow. Shared by the ground (Meadow.shader) and the grass
// cards (Grass.shader), so the 40 m edge of the cards does not show. Needs FleeceNoise.hlsl.

// Baked once over 512 m by PastureBake.shader (WorldBuilder), since it takes six noises.
TEXTURE2D(_PastureMap);
#define PASTURE_ORIGIN float2(-196.0, -256.0)
#define PASTURE_SIZE 512.0

// x clover (cool, darker green), y buttercups, z daisies, w dry seed heads; 0 to 1.
float4 PastureMixFresh(float2 xz)
{
    float a = FleeceNoise3(float3(xz * 0.09, 11.0)) * 0.65 + FleeceNoise3(float3(xz * 0.31, 5.0)) * 0.35;
    float b = FleeceNoise3(float3(xz * 0.055, 23.0)) * 0.6 + FleeceNoise3(float3(xz * 0.23, 29.0)) * 0.4;
    float c = FleeceNoise3(float3(xz * 0.035, 41.0)) * 0.6 + FleeceNoise3(float3(xz * 0.17, 47.0)) * 0.4;
    return float4(smoothstep(0.45, 0.75, a), smoothstep(0.50, 0.78, b), smoothstep(0.50, 0.78, 1.0 - a), smoothstep(0.45, 0.78, c));
}

float4 PastureMix(float2 xz) { return SAMPLE_TEXTURE2D(_PastureMap, sampler_LinearRepeat, (xz - PASTURE_ORIGIN) / PASTURE_SIZE); }
float4 PastureMixLod0(float2 xz) { return SAMPLE_TEXTURE2D_LOD(_PastureMap, sampler_LinearRepeat, (xz - PASTURE_ORIGIN) / PASTURE_SIZE, 0); }

// The green down among the blades: the foot of every blade and the ground between them.
float3 GrassGround(float3 root, float3 tip) { return lerp(root, tip, 0.22); }

// Tints a green by what grows there.
float3 PastureTint(float3 green, float4 mix)
{
    green *= lerp(float3(1, 1, 1), float3(0.74, 0.90, 1.0), mix.x * 0.7);
    green *= lerp(float3(1, 1, 1), float3(1.35, 1.10, 0.95), mix.w * 0.6);
    return green;
}
#endif
