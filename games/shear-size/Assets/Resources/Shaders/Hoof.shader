// The giant cloven hoof: dark horn with grey-amber streaks running down the wall,
// growth rings every 25 cm, a matte band at the hairline, mud and grass stain on
// the lowest 60 cm, and a dark cleft. Vertex colour R = height (0-1 over 3.2 m),
// G = cleft cavity, B = the worn rim at the ground (from tools/blender/hoof.py).
Shader "ShearSize/Hoof"
{
    Properties
    {
        _HornColor ("Horn", Color) = (0.062, 0.052, 0.042, 1)
        _StreakColor ("Streak", Color) = (0.19, 0.155, 0.11, 1)
        _MudColor ("Mud", Color) = (0.075, 0.06, 0.04, 1)
        _Smoothness ("Smoothness", Float) = 0.38
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        CBUFFER_START(UnityPerMaterial)
            float4 _HornColor;
            float4 _StreakColor;
            float4 _MudColor;
            float _Smoothness;
        CBUFFER_END
        ENDHLSL

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE _MAIN_LIGHT_SHADOWS_SCREEN
            #pragma multi_compile_fragment _ _SHADOWS_SOFT _SHADOWS_SOFT_LOW _SHADOWS_SOFT_MEDIUM _SHADOWS_SOFT_HIGH
            #pragma multi_compile_fog
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float4 color : COLOR; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                float3 positionOS : TEXCOORD2;
                float4 color : TEXCOORD3;
                float fogFactor : TEXCOORD4;
            };

            #include "FleeceNoise.hlsl"

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.positionOS = v.positionOS.xyz;
                o.color = v.color;
                o.fogFactor = ComputeFogFactor(o.positionCS.z);
                return o;
            }

            half4 frag(Varyings i) : SV_Target
            {
                float3 p = i.positionWS;
                float3 n = normalize(i.normalWS);
                float h = p.y; // metres above the meadow
                // Streaks: noise stretched 12x along the height, so it runs down the wall.
                // Turned off the axes and bent, or the noise grid shows as plaid.
                float2 r = float2(p.x * 0.8 - p.z * 0.6, p.x * 0.6 + p.z * 0.8) + (float2(FleeceNoise3(p * 0.9 + 60.0), FleeceNoise3(p * 0.9 + 80.0)) - 0.5) * 0.9;
                float3 q = float3(r.x * 2.2, p.y * 0.18 + r.y * 0.07, r.y * 2.2);
                float streak = FleeceNoise3(q) * 0.65 + FleeceNoise3(q * 3.1 + 7.0) * 0.35;
                streak = smoothstep(0.35, 0.95, streak);
                float3 albedo = lerp(_HornColor.rgb, _StreakColor.rgb, streak * 0.45);
                // Growth rings along the modelled ridges (hoof.py), climbing from toe to heel, uneven.
                float ringPhase = (h + 0.22 * (p.x - 112.4)) / 0.24 + 0.9 * FleeceNoise3(p * 0.7);
                float ring = pow(abs(sin(ringPhase * 3.14159)), 3.0) * lerp(0.4, 1.0, FleeceNoise3(p * 1.3 + 40.0));
                albedo *= 1.45 * lerp(1.0, 0.6, ring);
                float smooth = _Smoothness * lerp(1.0, 0.75, ring);
                // Matte, lighter band at the hairline (top of the wall).
                // Short hair grows down over the coronet, ragged at its edge.
                float strand = FleeceNoise3(float3(p.x * 13.0, p.y * 1.5, p.z * 13.0));
                float hair = smoothstep(0.80, 0.86, i.color.r + (strand - 0.5) * 0.16);
                albedo = lerp(albedo, float3(0.070, 0.055, 0.040) * lerp(0.5, 1.3, strand), hair);
                smooth *= 1.0 - 0.7 * hair;
                // Mud and grass stain on the lowest 60 cm, patchy.
                float mudN = FleeceNoise3(p * 1.7);
                float mud = saturate((0.6 + 0.35 * mudN - h) / 0.25);
                float grass = saturate((0.25 - h) / 0.2) * smoothstep(0.5, 0.8, FleeceNoise3(p * 3.3 + 2.0));
                albedo = lerp(albedo, _MudColor.rgb, mud * 0.85);
                albedo = lerp(albedo, float3(0.05, 0.065, 0.025), grass * 0.6);
                smooth *= 1.0 - 0.8 * mud;
                // The rim: darker horn, split by cracks that run up from the ground, pale where chipped.
                float rim = i.color.b;
                float around = FleeceNoise3(float3(p.x * 2.6, p.y * 0.35, p.z * 2.6) + 31.0);
                float crack = 1.0 - smoothstep(0.0, 0.05, abs(around - 0.5));
                crack *= 1.0 - smoothstep(0.5, 1.7, h + 0.9 * FleeceNoise3(p * 0.9 + 5.0));
                albedo *= lerp(1.0, 0.32, rim);
                albedo = lerp(albedo, float3(0.085, 0.07, 0.054), smoothstep(0.55, 0.85, FleeceNoise3(p * 9.0 + 13.0)) * rim * 0.5);
                albedo *= 1.0 - 0.75 * crack;
                float scuff = smoothstep(0.35, 0.95, FleeceNoise3(float3(p.x * 9.0, p.y * 1.6, p.z * 9.0) + 3.0)) * smoothstep(0.45, 0.7, FleeceNoise3(p * 0.9 + 8.0));
                albedo *= 1.0 + 0.45 * scuff * (1.0 - hair);
                smooth *= 1.0 - 0.6 * max(crack, scuff);
                // Vertical grain: fine tubules running down the wall.
                float grain = FleeceNoise3(float3(r.x * 15.0, p.y * 0.7 + r.y, r.y * 15.0));
                float grainFar = 1.0 - smoothstep(14.0, 40.0, distance(p, _WorldSpaceCameraPos));
                albedo *= lerp(1.0, lerp(0.55, 1.45, grain), grainFar * (1.0 - hair));
                // The sole line: a dark edge where the wall meets the ground and the wool, nicked by chips.
                float sole = 1.0 - smoothstep(0.70, 0.80, h + (FleeceNoise3(p * 3.3 + 50.0) - 0.5) * 0.35);
                albedo = lerp(albedo, float3(0.010, 0.008, 0.007), sole * 0.9);
                smooth = lerp(max(smooth, 0.62 - 0.25 * grain * grainFar), 0.25, max(hair, sole * 0.8));
                float occlusion = (1.0 - 0.8 * i.color.g) * lerp(1.0, 0.6, sole);
                // Bump from the streak noise so the wall isn't plastic-smooth.
                float e = 0.03;
                float b0 = FleeceNoise3(q * 4.0);
                float bx = FleeceNoise3((q + float3(e * 2.2, 0, 0)) * 4.0);
                float bz = FleeceNoise3((q + float3(0, 0, e * 2.2)) * 4.0);
                n = normalize(n - float3(bx - b0, 0, bz - b0) * 0.25);

                float3 V = normalize(GetWorldSpaceViewDir(p));
                Light L = GetMainLight(TransformWorldToShadowCoord(p));
                L.shadowAttenuation *= CloudShadow(p);
                float ndl = saturate(dot(n, L.direction));
                float3 H = normalize(L.direction + V);
                float rough = max(0.08, (1.0 - smooth) * (1.0 - smooth));
                float a2 = rough * rough;
                float d = dot(n, H) * dot(n, H) * (a2 - 1.0) + 1.0;
                float ggx = a2 / (3.14159 * d * d + 1e-4);
                float fres = 0.04 + 0.96 * pow(1.0 - saturate(dot(n, V)), 5.0);
                float3 spec = ggx * 0.04 * L.color * ndl * L.shadowAttenuation * lerp(0.38, 0.05, max(hair, sole));
                float3 envRaw = GlossyEnvironmentReflection(reflect(-V, n), 1.0 - smooth, occlusion);
                float3 env = dot(envRaw, float3(0.3, 0.59, 0.11)) * float3(0.9, 0.86, 0.8) * fres * 0.9 * (1.0 - hair) * (1.0 - 0.8 * sole); // neutral, no blue sheen
                float3 ambient = SampleSH(n);
                float3 col = albedo * (L.color * L.shadowAttenuation * ndl + ambient) * occlusion + spec + env;
                col = MixFog(col, i.fogFactor);
                return half4(col, 1);
            }
            ENDHLSL
        }

        Pass
        {
            Name "ShadowCaster"
            Tags { "LightMode" = "ShadowCaster" }
            ZWrite On
            ColorMask 0
            HLSLPROGRAM
            #pragma vertex vertShadow
            #pragma fragment fragShadow
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Shadows.hlsl"
            float3 _LightDirection;
            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; };
            float4 vertShadow(Attributes v) : SV_POSITION
            {
                float3 wp = TransformObjectToWorld(v.positionOS.xyz);
                float3 wn = TransformObjectToWorldNormal(v.normalOS);
                float4 cs = TransformWorldToHClip(ApplyShadowBias(wp, wn, _LightDirection));
                #if UNITY_REVERSED_Z
                    cs.z = min(cs.z, UNITY_NEAR_CLIP_VALUE);
                #else
                    cs.z = max(cs.z, UNITY_NEAR_CLIP_VALUE);
                #endif
                return cs;
            }
            half4 fragShadow() : SV_Target { return 0; }
            ENDHLSL
        }
    }
}
