// Fleece on the cuttable height field (feel spec section 3).
// One base surface displaced from the wool textures, plus shells for the top
// 5 cm of fuzz. Colour comes from how far below the original tip a fragment
// sits, so every cut exposes cleaner wool: grey tip, lanolin, clean white,
// then pink skin through stubble.
Shader "ShearSize/Wool"
{
    Properties
    {
        _LockTex ("Lock mask (R threshold, G distance, B id)", 2D) = "white" {}
        _ShellIndex ("Shell index (0 = base)", Float) = 0
        _ShellCount ("Shell count", Float) = 16
        _FuzzLength ("Fuzz length m", Float) = 0.05
        _ClipNear ("Clip inside near rect", Float) = 0
    }

    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

        CBUFFER_START(UnityPerMaterial)
            float4 _LockTex_ST;
            float _ShellIndex;
            float _ShellCount;
            float _FuzzLength;
            float _ClipNear;
        CBUFFER_END

        TEXTURE2D(_WoolCur);  SAMPLER(sampler_WoolCur);
        TEXTURE2D(_WoolOrig); SAMPLER(sampler_WoolOrig);
        TEXTURE2D(_WoolSkin); SAMPLER(sampler_WoolSkin);
        TEXTURE2D(_LockTex);  SAMPLER(sampler_LockTex);
        float4 _WoolOrigin;   // x0, z0, size, cell
        float4 _WoolNearRect; // xmin, zmin, xmax, zmax of the near patch

        #define WOOL_MAX_H 8.0

        float2 WoolUV(float2 xz) { return (xz - _WoolOrigin.xy) / _WoolOrigin.z; }
        float HCur(float2 uv)  { return SAMPLE_TEXTURE2D_LOD(_WoolCur,  sampler_WoolCur,  uv, 0).r * WOOL_MAX_H; }
        float HOrig(float2 uv) { return SAMPLE_TEXTURE2D_LOD(_WoolOrig, sampler_WoolOrig, uv, 0).r * WOOL_MAX_H; }
        float HSkin(float2 uv) { return SAMPLE_TEXTURE2D_LOD(_WoolSkin, sampler_WoolSkin, uv, 0).r * WOOL_MAX_H; }

        struct WoolSurface
        {
            float3 positionWS;
            float3 normalWS;
            float cur;
            float orig;
            float wool;
            float fuzz;
            float shellH;
            float ao;
        };

        WoolSurface Displace(float3 positionOS, float shellIndex, bool withAO)
        {
            WoolSurface s;
            float3 wp = TransformObjectToWorld(positionOS);
            float2 uv = WoolUV(wp.xz);
            float texel = 1.0 / 1024.0;
            float cell = _WoolOrigin.w;
            s.cur = HCur(uv);
            s.orig = HOrig(uv);
            float skin = HSkin(uv);
            s.wool = max(s.cur - skin, 0);
            s.fuzz = min(_FuzzLength, s.wool);

            float hx = HCur(uv + float2(texel, 0)) - HCur(uv - float2(texel, 0));
            float hz = HCur(uv + float2(0, texel)) - HCur(uv - float2(0, texel));
            s.normalWS = normalize(float3(-hx, 2.0 * cell, -hz));

            s.shellH = shellIndex / max(_ShellCount, 1.0);
            wp.y = s.cur - s.fuzz;
            wp += s.normalWS * (s.fuzz * s.shellH);
            s.positionWS = wp;

            s.ao = 1.0;
            if (withAO)
            {
                // Height-field AO: a cell below its neighbours darkens (up to 45%).
                float sum = 0;
                float2 r1 = float2(0.09, 0.09) / _WoolOrigin.z;
                float2 r2 = float2(0.30, 0.30) / _WoolOrigin.z;
                sum += HCur(uv + float2( r1.x, 0)) + HCur(uv + float2(-r1.x, 0));
                sum += HCur(uv + float2(0,  r1.y)) + HCur(uv + float2(0, -r1.y));
                sum += HCur(uv + float2( r2.x, 0)) + HCur(uv + float2(-r2.x, 0));
                sum += HCur(uv + float2(0,  r2.y)) + HCur(uv + float2(0, -r2.y));
                float above = sum / 8.0 - s.cur;
                s.ao = 1.0 - 0.45 * saturate(above / 0.25);
            }
            return s;
        }
        ENDHLSL

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            Cull Back
            ZWrite On

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE _MAIN_LIGHT_SHADOWS_SCREEN
            #pragma multi_compile_fragment _ _SHADOWS_SOFT _SHADOWS_SOFT_LOW _SHADOWS_SOFT_MEDIUM _SHADOWS_SOFT_HIGH
            #pragma multi_compile_fog

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

            struct Attributes { float4 positionOS : POSITION; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS   : TEXCOORD1;
                float4 data       : TEXCOORD2; // orig, wool, fuzz, ao
                float  fogFactor  : TEXCOORD3;
            };

            Varyings vert(Attributes v)
            {
                WoolSurface s = Displace(v.positionOS.xyz, _ShellIndex, true);
                Varyings o;
                o.positionWS = s.positionWS;
                o.normalWS = s.normalWS;
                o.positionCS = TransformWorldToHClip(s.positionWS);
                o.data = float4(s.orig, s.wool, s.fuzz, s.ao);
                o.fogFactor = ComputeFogFactor(o.positionCS.z);
                return o;
            }

            float3 Lin(float3 srgb) { return SRGBToLinear(srgb); }

            half4 frag(Varyings i) : SV_Target
            {
                float orig = i.data.x, wool = i.data.y, fuzz = i.data.z, ao = i.data.w;
                if (_ClipNear > 0.5 && i.positionWS.x > _WoolNearRect.x && i.positionWS.z > _WoolNearRect.y
                    && i.positionWS.x < _WoolNearRect.z && i.positionWS.z < _WoolNearRect.w)
                    discard;

                float2 luv = i.positionWS.xz / 0.32;
                float4 lock = SAMPLE_TEXTURE2D(_LockTex, sampler_LockTex, luv);
                float h = _ShellIndex / max(_ShellCount, 1.0);

                if (_ShellIndex > 0.5)
                {
                    if (fuzz < 0.002) discard;
                    // Crimp, then re-read the lock under the wavy fibre.
                    luv += (0.0015 / 0.32) * sin(h * 25.0 + lock.b * 6.2832);
                    lock = SAMPLE_TEXTURE2D(_LockTex, sampler_LockTex, luv);
                    float taper = 1.0 - lock.g;
                    float threshold = lock.r * (0.25 + 0.75 * sqrt(saturate(taper)));
                    clip(threshold - h);
                }

                // Depth below the original tip decides the layer.
                float d = max(i.data.x - i.positionWS.y, 0);
                float3 tipA = Lin(float3(0.557, 0.529, 0.471));   // #8E8778
                float3 tipB = Lin(float3(0.435, 0.400, 0.341));   // #6F6657
                float3 lanA = Lin(float3(0.847, 0.765, 0.541));   // #D8C38A
                float3 lanB = Lin(float3(0.918, 0.875, 0.741));   // #EADFBD
                float3 clean = Lin(float3(0.957, 0.941, 0.894));  // #F4F0E4
                float3 skinC = Lin(float3(0.878, 0.706, 0.651));  // #E0B4A6

                float3 tip = lerp(tipA, tipB, smoothstep(0.3, 0.8, lock.b));
                float3 lan = lerp(lanA, lanB, saturate((d - 0.03) / 0.05));
                float3 albedo = lerp(tip, lan, smoothstep(0.022, 0.038, d));
                albedo = lerp(albedo, clean, smoothstep(0.07, 0.09, d));

                // Stubble over skin where almost nothing is left.
                float stubble = 1.0 - smoothstep(0.008, 0.015, wool);
                float stubbleWhite = step(0.45, lock.r) * 0.6;
                albedo = lerp(albedo, lerp(skinC, clean, stubbleWhite), stubble);

                // Meadow cells that never had wool: let the ground show through.
                float3 grass = Lin(float3(0.29, 0.33, 0.17));
                bool isGround = (orig - HSkin(WoolUV(i.positionWS.xz))) < 0.003;
                if (isGround) albedo = grass;

                float3 n = normalize(i.normalWS);
                float3 V = normalize(GetWorldSpaceViewDir(i.positionWS));
                float4 sc = TransformWorldToShadowCoord(i.positionWS);
                Light L = GetMainLight(sc);
                float shadow = L.shadowAttenuation;

                float wrapped = saturate((dot(n, L.direction) + 0.5) / 1.5);
                float tipMask = (1.0 - smoothstep(0.02, 0.05, d)) * saturate(fuzz / 0.02);
                float back = pow(saturate(dot(V, -L.direction)), 3.0) * 0.6 * tipMask;
                float sheen = pow(1.0 - saturate(dot(n, V)), 4.0) * 0.25 * (1.0 - stubble);

                float shellAO = lerp(1.0, lerp(0.30, 1.0, pow(h, 1.5)), saturate(fuzz / 0.02));
                float occlusion = shellAO * ao;

                float3 ambient = SampleSH(n);
                float3 col = albedo * (L.color * shadow * wrapped + ambient) * occlusion;
                col += albedo * L.color * shadow * back;
                col += sheen * (ambient + L.color * shadow * 0.5) * occlusion;
                if (isGround) col = albedo * (L.color * shadow * saturate(dot(n, L.direction)) + ambient) * ao;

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
            ZTest LEqual
            ColorMask 0
            Cull Back

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vertShadow
            #pragma fragment fragShadow
            #pragma multi_compile_vertex _ _CASTING_PUNCTUAL_LIGHT_SHADOW
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Shadows.hlsl"

            float3 _LightDirection;
            float3 _LightPosition;

            struct Attributes { float4 positionOS : POSITION; };
            struct Varyings { float4 positionCS : SV_POSITION; };

            Varyings vertShadow(Attributes v)
            {
                WoolSurface s = Displace(v.positionOS.xyz, 0, false);
                s.positionWS.y += s.fuzz; // the fuzz shades what is under it too
                Varyings o;
                float4 cs = TransformWorldToHClip(ApplyShadowBias(s.positionWS, s.normalWS, _LightDirection));
                #if UNITY_REVERSED_Z
                    cs.z = min(cs.z, UNITY_NEAR_CLIP_VALUE);
                #else
                    cs.z = max(cs.z, UNITY_NEAR_CLIP_VALUE);
                #endif
                o.positionCS = cs;
                return o;
            }

            half4 fragShadow(Varyings i) : SV_Target { return 0; }
            ENDHLSL
        }
    }
}
