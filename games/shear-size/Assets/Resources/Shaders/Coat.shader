// The sheepdogs' coat (tools/blender/dog.py): locks of hair over a skin, lit along the hair.
// Vertex colour rgb = albedo (sRGB), a = place along a lock (0 root .. 0.8 tip, 1 = wet: eye, nose).
// uv0 = standing position and the place across a lock (1 on the bare skin); tangent = lie of the hair.
// _Brown (per dog, Dogs.cs) turns the black hair toward liver brown.
Shader "ShearSize/Coat"
{
    Properties { _Brown ("Brown instead of black", Range(0, 1)) = 0 }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry" }
        Cull Off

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
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            #include "FleeceNoise.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float _Brown;
            CBUFFER_END

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float4 tangentOS : TANGENT; float4 color : COLOR; float4 rest : TEXCOORD0; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                float3 hairWS : TEXCOORD2;
                float4 rest : TEXCOORD3;
                float4 color : TEXCOORD4;
            };

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.hairWS = TransformObjectToWorldDir(v.tangentOS.xyz);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.rest = v.rest;
                o.color = v.color;
                return o;
            }

            half4 frag(Varyings i) : SV_Target
            {
                float3 p = i.positionWS, n = normalize(i.normalWS), t = normalize(i.hairWS);
                float3 V = normalize(GetWorldSpaceViewDir(p));
                float wet = step(0.93, i.color.a), along = i.color.a;
                float close = 1.0 - smoothstep(2.0, 7.0, distance(p, _WorldSpaceCameraPos));
                float3 albedo = pow(saturate(i.color.rgb), 2.2);
                float black = (1.0 - smoothstep(0.03, 0.15, albedo.g)) * (1.0 - wet);
                albedo += _Brown * black * float3(0.055, 0.022, 0.008);

                // Single hairs: fine lines along the lock, gone before they shimmer.
                float skin = step(0.9, i.rest.w);
                float3 q = lerp(float3(i.rest.w * 11.0, along * 1.5, 0.0) + i.rest.xyz * 40.0, i.rest.xyz * float3(210.0, 90.0, 60.0), skin);
                float hair = lerp(0.5, FleeceNoise3(q), close * (1.0 - wet));
                albedo *= lerp(0.72, 1.28, hair);
                float deep = lerp(lerp(0.50, 1.0, smoothstep(0.0, 0.42, along)), 1.0, wet);   // shaded at the roots

                Light L = GetMainLight(TransformWorldToShadowCoord(p));
                L.shadowAttenuation *= CloudShadow(p);
                float ndl = dot(n, L.direction);
                float lit = lerp(saturate((ndl + 0.25) / 1.25), saturate(ndl), wet) * L.shadowAttenuation;
                float3 H = normalize(L.direction + V);
                // Sheen along the hair: a tight one from the surface and a broad one, tinted by the coat.
                float3 t1 = normalize(t + n * (0.12 + 0.25 * (hair - 0.5))), t2 = normalize(t - n * 0.10);
                float s1 = sqrt(saturate(1.0 - dot(t1, H) * dot(t1, H))), s2 = sqrt(saturate(1.0 - dot(t2, H) * dot(t2, H)));
                float3 sheen = (pow(s1, 80.0) * 0.042 + pow(s2, 16.0) * (0.0022 + albedo * 0.08)) * float3(0.80, 0.94, 1.12) * lerp(0.5, 1.3, hair) * saturate(ndl * 2.0 + 0.3);
                float3 gleam = pow(saturate(dot(n, H)), 260.0) * 1.6 + pow(saturate(dot(n, H)), 24.0) * 0.06;
                float3 col = albedo * (L.color * lit + SampleSH(n)) * deep;
                col += L.color * L.shadowAttenuation * lerp(sheen * deep, gleam, wet);
                // Light coming through the loose hair at the edge, when the sun is behind.
                float edge = pow(1.0 - saturate(dot(n, V)), 3.0) * pow(saturate(dot(-V, L.direction)), 3.0) * smoothstep(0.2, 0.8, along);
                col += L.color * L.shadowAttenuation * (albedo + 0.02) * edge * 0.6 * (1.0 - wet);
                // The eye and nose mirror a little sky.
                col += wet * (0.03 + 0.35 * pow(1.0 - saturate(dot(n, V)), 5.0)) * SampleSH(reflect(-V, n));
                return half4(Haze(col, p), 1);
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
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Shadows.hlsl"
            CBUFFER_START(UnityPerMaterial)
                float _Brown;
            CBUFFER_END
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
