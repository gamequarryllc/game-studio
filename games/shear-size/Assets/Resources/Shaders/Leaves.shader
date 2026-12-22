// Hedges, bushes, crowns, reeds, ferns and flowers: cards cut out of Leaves.png (tools/blender/leaves.py),
// placed by scenery.py. Vertex colour: R, G the place on the sheet, B this card's own tint, A how much
// light gets to it. Normals are those of the whole bush, so it is lit as a mass and not card by card.
Shader "ShearSize/Leaves"
{
    Properties
    {
        _Sheet ("Leaves.png", 2D) = "white" {}
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "TransparentCutout" "Queue" = "AlphaTest" }
        Cull Off

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        TEXTURE2D(_Sheet); SAMPLER(sampler_Sheet);

        // Reeds, grass and flowers (the upper half of the sheet) bend from the foot; sprays only stir.
        float3 Wind(float3 p, float2 uv)
        {
            float up = uv.y > 0.5 ? frac(uv.y * 4.0) : 0.25;
            float t = _Time.y, gust = sin(t * 1.3 + p.x * 0.11 + p.z * 0.07) * 0.5 + 0.5;
            float sway = sin(t * 2.1 + p.x * 0.7 + p.z * 0.5 + p.y * 0.8) * (0.015 + 0.045 * gust) * up;
            p.xz += float2(sway, sway * 0.6);
            return p;
        }
        ENDHLSL

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            AlphaToMask On
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE _MAIN_LIGHT_SHADOWS_SCREEN
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            #include "FleeceNoise.hlsl"

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float4 color : COLOR; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                float2 uv : TEXCOORD2;
                float3 tint : TEXCOORD3;
                float light : TEXCOORD4;
            };

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionWS = Wind(TransformObjectToWorld(v.positionOS.xyz), v.color.rg);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.uv = v.color.rg;
                // Each card its own green, and slow drifts of older and younger growth along a hedge.
                float drift = FleeceNoise3(o.positionWS * 0.35);
                o.tint = lerp(float3(0.70, 0.80, 0.84), float3(1.16, 1.04, 0.84), saturate(v.color.b * 0.6 + drift * 0.55 - 0.05));
                o.light = v.color.a;
                return o;
            }

            half4 frag(Varyings i) : SV_Target
            {
                float4 leaf = SAMPLE_TEXTURE2D(_Sheet, sampler_Sheet, i.uv);
                float alpha = saturate((leaf.a - 0.45) / max(fwidth(leaf.a), 0.05) + 0.5);
                clip(alpha - 0.05);
                float3 p = i.positionWS, n = normalize(i.normalWS), V = normalize(_WorldSpaceCameraPos - p);
                float3 albedo = leaf.rgb * i.tint;
                Light L = GetMainLight(TransformWorldToShadowCoord(p));
                L.shadowAttenuation *= CloudShadow(p);
                float open = lerp(0.16, 1.0, smoothstep(0.02, 0.72, i.light));     // how deep in the bush
                float wrap = saturate((dot(n, L.direction) + 0.35) / 1.35);
                // Thin leaves glow yellow-green with the sun behind them, most at the outline.
                float behind = saturate(dot(V, -L.direction) * 0.6 + 0.4);
                float glow = behind * behind * saturate(0.75 - dot(n, L.direction) * 0.5) * smoothstep(0.35, 0.9, i.light) * 0.42;
                float3 sun = L.color * L.shadowAttenuation;
                float3 col = albedo * (sun * wrap + SampleSH(n) * lerp(0.75, 1.0, saturate(n.y)) + float3(0.02, 0.024, 0.008) * L.color) * open;
                col += albedo * float3(1.25, 1.15, 0.45) * sun * glow;
                return half4(Haze(col, p), alpha);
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
            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float4 color : COLOR; };
            struct V2F { float4 pos : SV_POSITION; float2 uv : TEXCOORD0; };
            V2F vertShadow(Attributes v)
            {
                V2F o;
                float3 wn = TransformObjectToWorldNormal(v.normalOS);
                float3 wp = Wind(TransformObjectToWorld(v.positionOS.xyz), v.color.rg) - wn * 0.16; // inside the leaves it shades, as in Scenery.shader
                float4 cs = TransformWorldToHClip(ApplyShadowBias(wp, wn, _LightDirection));
                #if UNITY_REVERSED_Z
                    cs.z = min(cs.z, UNITY_NEAR_CLIP_VALUE);
                #else
                    cs.z = max(cs.z, UNITY_NEAR_CLIP_VALUE);
                #endif
                o.pos = cs; o.uv = v.color.rg;
                return o;
            }
            half4 fragShadow(V2F i) : SV_Target { clip(SAMPLE_TEXTURE2D(_Sheet, sampler_Sheet, i.uv).a - 0.45); return 0; }
            ENDHLSL
        }
    }
}
