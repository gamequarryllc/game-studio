// Conifers from tools/blender/trees.py. Vertex colour: R, G = the branch quad's UV,
// B = part (0 bark, 1 foliage), A = random. Needles are cut out procedurally:
// a twig down the middle of each branch with combs of needles either side.
Shader "ShearSize/Tree"
{
    Properties
    {
        _Needle ("Needles", Color) = (0.035, 0.06, 0.03, 1)
        _NeedleLight ("Needle tips", Color) = (0.09, 0.14, 0.05, 1)
        _Bark ("Bark", Color) = (0.12, 0.09, 0.07, 1)
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "TransparentCutout" "Queue" = "AlphaTest" }
        Cull Off

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        CBUFFER_START(UnityPerMaterial)
            float4 _Needle, _NeedleLight, _Bark;
        CBUFFER_END

        // 1 where there are needles (or bark), 0 in the gaps.
        float NeedleMask(float4 c)
        {
            if (c.b < 0.5) return 1.0;
            float u = c.r, v = c.g;
            float across = abs(v - 0.5) * 2.0;                   // 0 at the twig, 1 at the edge
            float outline = (1.0 - u * u) * 0.95 + 0.05;
            if (across > outline) return 0.0;
            float comb = abs(frac(u * 46.0 + across * 3.0 + c.a * 7.0) - 0.5);
            float twig = step(across, 0.06);
            return max(twig, step(comb, 0.22 + 0.2 * (1.0 - across)));
        }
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
            #pragma multi_compile_fog
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            #include "FleeceNoise.hlsl"

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float4 color : COLOR; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                float4 color : TEXCOORD2;
                float fogFactor : TEXCOORD3;
            };

            Varyings vert(Attributes v)
            {
                Varyings o;
                float3 wp = TransformObjectToWorld(v.positionOS.xyz);
                // Branch tips sway a little in the wind.
                float sway = sin(_Time.y * 0.9 + wp.x * 0.13 + wp.z * 0.07) * 0.08 * v.color.r * v.color.b;
                wp.xz += sway;
                o.positionWS = wp;
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.positionCS = TransformWorldToHClip(wp);
                o.color = v.color;
                o.fogFactor = ComputeFogFactor(o.positionCS.z);
                return o;
            }

            half4 frag(Varyings i) : SV_Target
            {
                clip(NeedleMask(i.color) - 0.5);
                float3 p = i.positionWS;
                float foliage = step(0.5, i.color.b);
                float3 needle = lerp(_Needle.rgb, _NeedleLight.rgb, saturate(i.color.r * 0.8 + (i.color.a - 0.5) * 0.6));
                float3 bark = _Bark.rgb * lerp(0.7, 1.2, FleeceNoise3(p * float3(6.0, 1.0, 6.0)));
                float3 albedo = lerp(bark, needle, foliage);
                // Branches are cards: light them as a soft volume rather than by the quad's normal.
                Light L = GetMainLight(TransformWorldToShadowCoord(p));
                L.shadowAttenuation *= CloudShadow(p);
                float3 n = normalize(lerp(normalize(i.normalWS), float3(0, 1, 0), 0.6 * foliage));
                float wrap = saturate((dot(n, L.direction) + 0.6) / 1.6);
                float3 V = normalize(GetWorldSpaceViewDir(p));
                float through = pow(saturate(dot(V, -L.direction)), 4.0) * 0.4 * foliage;
                float ao = lerp(0.55, 1.0, saturate(i.color.r + (1.0 - foliage)));
                float3 col = albedo * (L.color * L.shadowAttenuation * (wrap + through) + SampleSH(float3(0, 1, 0)) * 0.9) * ao;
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
            Cull Off
            HLSLPROGRAM
            #pragma vertex vertShadow
            #pragma fragment fragShadow
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Shadows.hlsl"
            float3 _LightDirection;
            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float4 color : COLOR; };
            struct V2F { float4 pos : SV_POSITION; float4 color : TEXCOORD0; };
            V2F vertShadow(Attributes v)
            {
                V2F o;
                float3 wp = TransformObjectToWorld(v.positionOS.xyz);
                float3 wn = TransformObjectToWorldNormal(v.normalOS);
                float4 cs = TransformWorldToHClip(ApplyShadowBias(wp, wn, _LightDirection));
                #if UNITY_REVERSED_Z
                    cs.z = min(cs.z, UNITY_NEAR_CLIP_VALUE);
                #else
                    cs.z = max(cs.z, UNITY_NEAR_CLIP_VALUE);
                #endif
                o.pos = cs; o.color = v.color;
                return o;
            }
            half4 fragShadow(V2F i) : SV_Target { clip(NeedleMask(i.color) - 0.5); return 0; }
            ENDHLSL
        }
    }
}
