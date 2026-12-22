// The ewe's wool, face and legs, for the layers of Ewe.shader (its comment says what the inputs are).
#ifndef SHEARSIZE_EWE
#define SHEARSIZE_EWE
#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
#include "FleeceNoise.hlsl"
#include "Fleece.hlsl"

#define EWE_TILE 0.38      // a lock is 2 to 3 cm wide on her
#define EWE_SHELLS 13.0    // metres; the shells have sunk into the fleece by here

struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float4 color : COLOR; float4 rest : TEXCOORD0; float3 restNormal : TEXCOORD1; };
struct Varyings
{
    float4 positionCS : SV_POSITION;
    float3 positionWS : TEXCOORD0;
    float3 normalWS : TEXCOORD1;
    float3 normalOS : TEXCOORD2;
    float4 rest : TEXCOORD3;
    float3 restNormal : TEXCOORD4;
    float4 color : TEXCOORD5;
};

// `shell` is how far off the fleece this layer stands: 0 the skin itself, then 0.5 and 1.
Varyings Grow(Attributes v, float shell)
{
    Varyings o;
    float3 p = v.positionOS.xyz;
    // By how far she is, not each corner: a triangle half put away would be a shard across the picture.
    float near = 1.0 - smoothstep(EWE_SHELLS * 0.6, EWE_SHELLS, distance(TransformObjectToWorld(float3(0, 0, 0)), _WorldSpaceCameraPos));
    p += v.normalOS * shell * 0.017 * near;
    o.rest = v.rest; o.restNormal = v.restNormal; o.color = v.color; o.normalOS = v.normalOS;
    o.positionWS = TransformObjectToWorld(p);
    o.normalWS = TransformObjectToWorldNormal(v.normalOS);
    o.positionCS = TransformWorldToHClip(o.positionWS);
    if (shell > 0.0 && (near <= 0.0 || v.color.a < 0.9)) o.positionCS = float4(0, 0, -2, 1); // nothing to draw: all corners in one spot
    return o;
}

// Turns v the shortest way that takes a to b: the wool's bumps, from the standing ewe to the bent one.
float3 Bend(float3 v, float3 a, float3 b) { float3 c = cross(a, b); return v + cross(c, v) + cross(c, cross(c, v)) / max(1.0 + dot(a, b), 0.05); }

half4 Shade(Varyings i, float shell)
{
    float3 p = i.positionWS, q = i.rest.xyz;
    float3 n0 = normalize(i.restNormal), n = normalize(i.normalWS), V = normalize(GetWorldSpaceViewDir(p));
    float wool = smoothstep(0.86, 0.93, i.color.a);
    FleeceDetail d = FleeceSample(q, ddx(q), ddy(q), FleeceWeights(n0), EWE_TILE);
    if (shell > 0.0) clip(d.height - lerp(0.30, 0.86, shell) - 0.5 * smoothstep(0.5, 0.1, i.rest.w)); // only the tips of locks reach out here
    float3 albedo = pow(saturate(i.color.rgb), 2.2);

    float3 slope = TransformObjectToWorldDir(Bend(d.slope, n0, normalize(i.normalOS)), false);
    slope -= n * dot(slope, n);
    float dist = distance(p, _WorldSpaceCameraPos);
    float3 m = normalize(n - slope * lerp(0.30, 0.24, smoothstep(4.0, 25.0, dist)) * wool);

    Light L = GetMainLight(TransformWorldToShadowCoord(p));
    float3 light = L.color * L.shadowAttenuation * CloudShadow(p);
    float3 ambient = SampleSH(m) * float3(1.04, 1.0, 0.92);
    float sky = lerp(0.42, 1.0, smoothstep(0.05, 0.95, i.rest.w));                    // folds, armpits and under the belly
    float under = lerp(0.62, 1.0, smoothstep(-0.9, 0.35, n.y));                         // the belly sees only grass
    float open = lerp(lerp(0.52, 0.74, smoothstep(4.0, 16.0, dist)), 1.08, smoothstep(0.10, 0.80, d.height + shell * 0.25)) * sky * under;
    // Each her own shade: greyer below 0, creamier above.
    float3 shade = _Tone < 0.0 ? lerp(float3(1, 1, 1), float3(0.74, 0.76, 0.79), -_Tone) : lerp(float3(1, 1, 1), float3(1.0, 0.92, 0.78), _Tone);
    float3 cream = albedo * (1.0 + d.tone * 0.12) * shade;
    float3 fleece = FleeceLit(cream, m, V, L.direction, light, ambient, open);

    // Face, ears and legs: short dark hair with a dull sheen; the eye and nose are wet.
    float ndl = dot(n, L.direction), lit = saturate((ndl + 0.15) / 1.15);
    float close = 1.0 - smoothstep(3.0, 9.0, dist);
    float hair = lerp(1.0, lerp(0.70, 1.30, FleeceNoise3(q * float3(260.0, 110.0, 110.0))), close * smoothstep(0.5, 0.65, i.color.a));
    float wet = smoothstep(0.45, 0.15, i.color.a), nh = saturate(dot(n, normalize(L.direction + V))), edge = 1.0 - saturate(dot(n, V));
    float3 skin = albedo * hair * (light * lit + ambient) * sky;
    skin += light * saturate(ndl * 2.0 + 0.2) * (pow(nh, 12.0) * 0.022 * hair + wet * pow(nh, 180.0) * 1.6) * sky;
    skin += ambient * edge * edge * edge * lerp(0.05, 0.35, wet) * sky;
    // A catchlight, so the eye lives in the dark face from any side: the bright sky, high on the ball of it.
    float eye = smoothstep(0.2, 0.12, i.color.a);
    skin += eye * smoothstep(0.90, 0.97, dot(n, normalize(V + float3(0.0, 0.55, 0.0) + L.direction * 0.3))) * float3(0.75, 0.80, 0.85);
    return half4(Haze(lerp(skin, fleece, wool), p), 1);
}
#endif
