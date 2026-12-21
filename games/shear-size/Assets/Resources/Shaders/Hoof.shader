// The giant cloven hoof: dark horn with grey-amber streaks running down the wall,
// growth rings every 25 cm, a matte band at the hairline, mud and grass stain on
// the lowest 60 cm, and a dark cleft. Vertex colour R = height (0-1 over 3.2 m),
// G = cleft cavity (from tools/blender/hoof.py).
Shader "ShearSize/Hoof"
{
    Properties
    {
        _HornColor ("Horn", Color) = (0.034, 0.027, 0.021, 1)
        _StreakColor ("Streak", Color) = (0.117, 0.088, 0.054, 1)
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
                float3 q = float3(p.x * 2.2, p.y * 0.18, p.z * 2.2);
                float streak = FleeceNoise3(q) * 0.65 + FleeceNoise3(q * 3.1 + 7.0) * 0.35;
                streak = smoothstep(0.45, 0.85, streak);
                float3 albedo = lerp(_HornColor.rgb, _StreakColor.rgb, streak * 0.8);
                // Growth rings every 25 cm, slightly wavy.
                float ringPhase = h / 0.25 + 0.4 * FleeceNoise3(p * 0.7);
                float ring = pow(abs(sin(ringPhase * 3.14159)), 6.0);
                albedo *= lerp(1.0, 0.78, ring);
                float smooth = _Smoothness * lerp(1.0, 0.75, ring);
                // Matte, lighter band at the hairline (top of the wall).
                float hair = smoothstep(0.82, 0.97, i.color.r);
                albedo = lerp(albedo, albedo * 1.6 + 0.01, hair);
                smooth *= 1.0 - 0.7 * hair;
                // Mud and grass stain on the lowest 60 cm, patchy.
                float mudN = FleeceNoise3(p * 1.7);
                float mud = saturate((0.6 + 0.35 * mudN - h) / 0.25);
                float grass = saturate((0.25 - h) / 0.2) * smoothstep(0.5, 0.8, FleeceNoise3(p * 3.3 + 2.0));
                albedo = lerp(albedo, _MudColor.rgb, mud * 0.85);
                albedo = lerp(albedo, float3(0.05, 0.065, 0.025), grass * 0.6);
                smooth *= 1.0 - 0.8 * mud;
                float occlusion = 1.0 - 0.7 * i.color.g;
                // Bump from the streak noise so the wall isn't plastic-smooth.
                float e = 0.03;
                float b0 = FleeceNoise3(q * 4.0);
                float bx = FleeceNoise3((q + float3(e * 2.2, 0, 0)) * 4.0);
                float bz = FleeceNoise3((q + float3(0, 0, e * 2.2)) * 4.0);
                n = normalize(n - float3(bx - b0, 0, bz - b0) * 0.6);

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
                float3 spec = ggx * 0.04 * L.color * ndl * L.shadowAttenuation * 0.25;
                float3 envRaw = GlossyEnvironmentReflection(reflect(-V, n), 1.0 - smooth, occlusion);
                float3 env = dot(envRaw, float3(0.3, 0.59, 0.11)) * float3(0.9, 0.86, 0.8) * fres * 0.35; // neutral, no blue sheen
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
