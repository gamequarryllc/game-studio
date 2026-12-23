// The spruces and the oak from tools/blender/trees.py. Vertex colour: B = part (0 bark, above 0.5 foliage),
// A = how much light gets there. B above 0.94 is a spruce's bough cut out of Trees.png (treesheet.py: B on
// the sheet is its shade), whose place there is R, G, and B the bough's own tint; 0.92 is the tree's dark heart.
// B = 0.8 is a spray of oak leaves (cut out too), B = 0.65 the solid dark heart of the crown;
// for both, R and G are the card's corners.
Shader "ShearSize/Tree"
{
    Properties
    {
        _Sheet ("Trees.png", 2D) = "white" {}
        _Spruce ("Needles, linear", Vector) = (0.014, 0.027, 0.013, 1)
        _SpruceLight ("Needle tips, linear", Vector) = (0.036, 0.056, 0.022, 1)
        _Bark ("Bark", Color) = (0.12, 0.09, 0.07, 1)
        _Leaf ("Oak leaves, linear", Vector) = (0.013, 0.024, 0.010, 1)
        _LeafLight ("Oak leaves in the light, linear", Vector) = (0.044, 0.063, 0.021, 1)
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "TransparentCutout" "Queue" = "AlphaTest" }
        Cull Off

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        CBUFFER_START(UnityPerMaterial)
            float4 _Spruce, _SpruceLight, _Bark, _Leaf, _LeafLight;
        CBUFFER_END
        TEXTURE2D(_Sheet); SAMPLER(sampler_Sheet);

        // A spray of about twenty leaves: one long oval in each cell of the card, set askew.
        // tone: this leaf's own shade, folded along its midrib.
        #define SPRAY 5.0
        float LeafMask(float2 uv, float seed, out float tone)
        {
            float2 g = uv * SPRAY, c = floor(g);
            float best = 0.0;
            tone = 1.0;
            for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++)
            {
                float2 k = c + float2(x, y);
                if (any(k < 0.0) || any(k > SPRAY - 1.0)) continue;
                float3 r = frac(sin(float3(dot(k, float2(12.99, 78.23)), dot(k, float2(39.35, 11.14)), dot(k, float2(73.16, 52.24))) + seed * 57.0) * 43758.55);
                if (length((k + 0.5) / SPRAY - 0.5) > 0.40 + 0.16 * r.z) continue;
                float2 d = g - k - 0.25 - 0.5 * r.xy;
                float a = r.z * 6.2832, ca = cos(a), sa = sin(a);
                d = float2(d.x * ca + d.y * sa, d.y * ca - d.x * sa);
                float lobes = 0.24 + 0.045 * sin(d.x * 22.0);
                if (d.x * d.x / 0.36 + d.y * d.y / (lobes * lobes) > 1.0) continue;
                best = 1.0; tone = lerp(0.72, 1.22, r.y) * (d.y > 0.0 ? 1.08 : 0.88);
            }
            return best;
        }

        // 1 where there are leaves, needles or bark, 0 in the gaps, and between the two at the edge of a needle.
        float Cover(float4 c, out float tone)
        {
            float4 bough = SAMPLE_TEXTURE2D(_Sheet, sampler_Sheet, c.rg);
            float edge = saturate((bough.a - 0.45) / max(fwidth(bough.a), 0.05) + 0.5);
            tone = 1.0;
            if (c.b < 0.72) return 1.0;
            if (c.b < 0.9) return LeafMask(c.rg, floor(c.a * 200.0) * 0.013, tone);
            if (c.b < 0.93) { tone = 0.35; return 1.0; }
            tone = bough.b;
            return edge;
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
                float4 color : TEXCOORD2;
            };

            Varyings vert(Attributes v)
            {
                Varyings o;
                float3 wp = TransformObjectToWorld(v.positionOS.xyz);
                // Branch tips sway a little in the wind.
                float sway = sin(_Time.y * 0.9 + wp.x * 0.13 + wp.z * 0.07) * 0.08 * (v.color.b > 0.9 ? v.color.a : v.color.r * v.color.b);
                wp.xz += sway;
                o.positionWS = wp;
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.positionCS = TransformWorldToHClip(wp);
                o.color = v.color;
                return o;
            }

            half4 frag(Varyings i) : SV_Target
            {
                float leafTone;
                float cover = Cover(i.color, leafTone);
                clip(cover - 0.05);
                float3 p = i.positionWS;
                float foliage = step(0.5, i.color.b);
                float spruce = step(0.9, i.color.b);
                float3 needle = lerp(_Spruce.rgb, _SpruceLight.rgb, saturate(i.color.a * 0.75 + (i.color.b - 0.97) * 8.0)) * lerp(0.8, 1.2, FleeceNoise3(p * 0.5));
                float3 bark = _Bark.rgb * lerp(0.7, 1.2, FleeceNoise3(p * float3(6.0, 1.0, 6.0)));
                float oak = step(i.color.b, 0.9) * foliage;
                needle = lerp(needle, lerp(_Leaf.rgb, _LeafLight.rgb, i.color.a) * leafTone * lerp(0.75, 1.25, FleeceNoise3(p * 0.7)), oak);
                float3 albedo = lerp(bark, needle, foliage);
                // Branches are cards: light them as a soft volume rather than by the quad's normal.
                Light L = GetMainLight(TransformWorldToShadowCoord(p));
                L.shadowAttenuation *= CloudShadow(p);
                float3 n = normalize(lerp(normalize(i.normalWS), float3(0, 1, 0), 0.15 * foliage));
                float wrap = saturate((dot(n, L.direction) + 0.6) / 1.6);
                float3 V = normalize(GetWorldSpaceViewDir(p));
                float through = pow(saturate(dot(V, -L.direction)), 4.0) * 0.4 * foliage;
                float ao = lerp(0.55, 1.0, saturate(i.color.a * 1.3 - 0.2 + (1.0 - foliage)));
                // The oak: deep shade inside the crown and under it, and thin leaves at its edge that glow against the sun.
                ao = lerp(ao, lerp(0.22, 1.0, smoothstep(0.10, 0.62, i.color.a)) * lerp(0.62, 1.0, saturate(n.y * 0.7 + 0.6)), oak);
                // A spruce: near black by the stem, and each twig shades the one under it.
                ao = lerp(ao, lerp(0.18, 1.0, smoothstep(0.05, 0.80, i.color.a)) * lerp(0.30, 1.0, leafTone), spruce);
                float3 sky = lerp(1.0, float3(0.80, 0.95, 1.10), oak) * SampleSH(float3(0, 1, 0)) * 0.9;
                float3 col = albedo * (L.color * L.shadowAttenuation * (wrap + through) + sky) * ao;
                float glow = pow(saturate(dot(V, -L.direction) * 0.6 + 0.4), 2.0) * saturate(0.5 - dot(n, L.direction) * 0.5 + 0.2);
                col += oak * _LeafLight.rgb * float3(1.7, 1.5, 0.35) * L.color * L.shadowAttenuation * glow * smoothstep(0.3, 0.8, i.color.a);
                col = Haze(col, i.positionWS);
                return half4(col, cover);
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
            half4 fragShadow(V2F i) : SV_Target { float tone; clip(Cover(i.color, tone) - 0.5); return 0; }
            ENDHLSL
        }
    }
}
