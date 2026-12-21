// The sheep's fleece seen from a distance (everything outside the cuttable
// patch). No shells: weathered fleece colour, blocky lumps at three scales as
// normal detail, and the same wrapped light and fog as the near wool.
Shader "ShearSize/FleeceFar"
{
    Properties
    {
        _TipColor ("Tip colour", Color) = (0.62, 0.59, 0.52, 1)
        _DeepColor ("Crevice colour", Color) = (0.42, 0.39, 0.33, 1)
        _BumpStrength ("Bump strength", Float) = 0.9
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        CBUFFER_START(UnityPerMaterial)
            float4 _TipColor;
            float4 _DeepColor;
            float _BumpStrength;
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

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                float fogFactor : TEXCOORD2;
            };

            float Hash3(float3 p)
            {
                p = frac(p * 0.3183099 + 0.1);
                p *= 17.0;
                return frac(p.x * p.y * p.z * (p.x + p.y + p.z));
            }

            float Noise3(float3 x)
            {
                float3 i = floor(x), f = frac(x);
                f = f * f * (3.0 - 2.0 * f);
                return lerp(lerp(lerp(Hash3(i + float3(0,0,0)), Hash3(i + float3(1,0,0)), f.x),
                                 lerp(Hash3(i + float3(0,1,0)), Hash3(i + float3(1,1,0)), f.x), f.y),
                            lerp(lerp(Hash3(i + float3(0,0,1)), Hash3(i + float3(1,0,1)), f.x),
                                 lerp(Hash3(i + float3(0,1,1)), Hash3(i + float3(1,1,1)), f.x), f.y), f.z);
            }

            // Fleece blocks: soft-topped lumps with darker cracks between them.
            float Lumps(float3 p)
            {
                float a = Noise3(p * 2.2);
                float b = Noise3(p * 6.5 + 17.0);
                float c = Noise3(p * 0.55 + 3.0);
                float blocks = 1.0 - abs(a * 2.0 - 1.0);
                return blocks * 0.55 + b * 0.25 + c * 0.2;
            }

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.fogFactor = ComputeFogFactor(o.positionCS.z);
                return o;
            }

            half4 frag(Varyings i) : SV_Target
            {
                float3 p = i.positionWS;
                float3 n = normalize(i.normalWS);
                float dist = distance(p, _WorldSpaceCameraPos);
                float e = 0.04;
                float h0 = Lumps(p);
                float3 g = float3(Lumps(p + float3(e,0,0)) - h0, Lumps(p + float3(0,e,0)) - h0, Lumps(p + float3(0,0,e)) - h0) / e;
                g -= n * dot(g, n);
                float fade = 1.0 / (1.0 + dist * 0.01);
                n = normalize(n - g * _BumpStrength * 0.12 * fade);

                float3 albedo = lerp(_DeepColor.rgb, _TipColor.rgb, smoothstep(0.25, 0.75, h0));
                float occlusion = lerp(0.55, 1.0, smoothstep(0.2, 0.7, h0));

                float3 V = normalize(GetWorldSpaceViewDir(p));
                Light L = GetMainLight(TransformWorldToShadowCoord(p));
                float wrapped = saturate((dot(n, L.direction) + 0.5) / 1.5);
                float back = pow(saturate(dot(V, -L.direction)), 3.0) * 0.35;
                float sheen = pow(1.0 - saturate(dot(n, V)), 4.0) * 0.2;
                float3 ambient = SampleSH(n) * float3(1.04, 1.0, 0.92);
                float3 col = albedo * (L.color * L.shadowAttenuation * (wrapped + back) + ambient) * occlusion;
                col += sheen * ambient;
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
