// The sheep's fleece seen from a distance (everything outside the cuttable patch).
// The big lumps are in the mesh; locks, tufts, colour and light come from Fleece.hlsl.
Shader "ShearSize/FleeceFar"
{
    Properties
    {
        _TipColor ("Tip colour", Color) = (0.62, 0.59, 0.52, 1)
        _DeepColor ("Dingy patches", Color) = (0.42, 0.39, 0.33, 1)
        _CutColor ("Fresh cut", Color) = (0.95, 0.94, 0.91, 1)
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry+55" }

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        CBUFFER_START(UnityPerMaterial)
            float4 _TipColor;
            float4 _DeepColor;
            float4 _CutColor;
        CBUFFER_END
        #include "FleeceBody.hlsl"
        // The mesh carries on 1 m into the window as a skirt that dives under the fine grid.
        bool InWindow(float3 wp) { return Inside(wp.xz) > 0.98; }
        float3 Sink(float3 wp, float wool)
        {
            wp = OnBody(wp, wool);
            if (Inside(wp.xz) > 0.5) wp.y -= 2.0;
            return wp;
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
            #pragma multi_compile_fragment _ _SHADOWS_SOFT _SHADOWS_SOFT_LOW _SHADOWS_SOFT_MEDIUM _SHADOWS_SOFT_HIGH
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float2 uv : TEXCOORD0; float2 skin : TEXCOORD1; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                float4 slow : TEXCOORD2;
                float4 skin : TEXCOORD3; // slope of the skin along x and z, metres of wool that grew on it, and that are left as drawn
            };

            #include "FleeceNoise.hlsl"
            #include "Fleece.hlsl"

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionWS = Sink(TransformObjectToWorld(v.positionOS.xyz), v.uv.x);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.slow = FleeceSlow(o.positionWS);
                o.skin = float4(v.skin, v.uv.x, v.uv.x * (1.0 - ShornAt(Tattered(TransformObjectToWorld(v.positionOS.xyz))).r));
                return o;
            }

            half4 frag(Varyings i) : SV_Target
            {
                float3 p = i.positionWS;
                if (InWindow(p)) discard;
                FadeByEye(p, i.positionCS.xy);
                float3 n0 = normalize(i.normalWS), n = n0;
                float dist = distance(p, _WorldSpaceCameraPos);
                float3 w = FleeceWeights(n0);
                float3 dx = ddx(p), dy = ddy(p);
                float3 V = normalize(GetWorldSpaceViewDir(p)), sun = GetMainLight().direction;
                // Shorn ground, with a shaded edge where the uncut wool stands over it.
                // The map is coarse, so the wool itself breaks up its edge: whole clumps stand or are gone.
                float2 shorn = ShornAt(Tattered(p));
                EndAtGrass(p, p.y, 0.5 * (0.99 - shorn.r));
                float fresh = 0.0, wall = 0.0, bare = 0.0, cut = 0.0, torn = 0.0;
                float2 about = float2(ShornAt(p + float3(1.5, 0, 1.5)).g, ShornAt(p - float3(1.5, 0, 1.5)).g);
                [branch] if (max(shorn.g, max(about.x, about.y)) > 0.0)
                {
                    float3 q = p + (float3(FleeceNoise3(p * 0.9), 0.5, FleeceNoise3(p * 0.9 + 17.0)) - 0.5) * 1.1;
                    cut = max(ShornAt(q).g, max(ShornAt(q + float3(0.5, 0, 0.5)).g, ShornAt(q - float3(0.5, 0, 0.5)).g)); // a stripe is thin from here
                    cut = lerp(cut, shorn.g, smoothstep(0.55, 0.95, 0.5 * (about.x + about.y))); // but so is a strip that was missed: with bare ground either side it is the wool that stands
                    torn = (FleeceNoise3(p * 2.6 + 5.0) - 0.5) * 0.6;
                    wall = saturate(cut - ShornAt(q + float3(sun.x, 0, sun.z) * 1.6).g); // the uncut wool shades the floor
                    // The wool left, by the map: its steps are 1/255 of the fleece, which is up to 5 m deep.
                    bare = 1.0 - smoothstep(0.03 + 0.010 * i.skin.z, 0.11 + 0.035 * i.skin.z, i.skin.w);
                }
                // Well inside the bare ground the wool need not be looked up at all.
                FleeceDetail locks = (FleeceDetail)0; float frayed = saturate(cut * 6.0); bool woolly = cut + (torn - 0.18) * frayed < 0.50 || bare < 1.0;
                [branch] if (woolly && dist < 60.0) locks = FleeceLocks(p, dx, dy, w, n0, V, dist, i.slow);
                else locks.height = 0.5;
                fresh = smoothstep(0.16, 0.50, cut + (torn + (locks.height - 0.5) * 0.35) * frayed);
                // Round a missed tuft that glows, the slope down to the skin is wool too, not a smooth rim of fresh cut.
                float2 glow = WoolGlowAt(p); float left = smoothstep(0.12, 0.45, 1.0 - shorn.r);
                fresh *= 1.0 - 0.8 * glow.r * left;
                wall *= fresh;
                float tone = 0.0, open = 1.0;
                [branch] if (min(fresh, bare) < 1.0) open = FleeceSurface(p, dx, dy, n, dist, w, locks, i.slow, tone);
                float3 albedo = FleeceColor(i.slow, tone);
                [branch] if (fresh > 0.0)
                {
                    // The mesh keeps the lumps of the fleece in its normals: with the wool gone, the skin's own.
                    float3 ns = normalize(lerp(n0, normalize(float3(-i.skin.x, 1.0, -i.skin.y)), shorn.r));
                    float3 cutCol = _FleeceCutG.rgb * (1.0 + tone * 0.4), g = 0.0; float lit = lerp(0.86, 1.06, saturate(open));
                    [branch] if (bare > 0.0)
                    {
                        Shorn skin = ShornSkin(p, dx, dy, FleeceWeights(ns), ns, V, sun, dist, i.slow);
                        cutCol = lerp(cutCol, skin.albedo, bare); g = skin.slope * bare; lit = lerp(lit, skin.open, bare);
                    }
                    g -= ns * dot(g, ns);
                    n = normalize(lerp(n, normalize(ns - g), fresh * lerp(0.6, 1.0, bare)));
                    albedo = lerp(albedo, cutCol, fresh);
                    open = lerp(open * FleeceShade(p), 0.92 * lit, fresh) * (1.0 - 0.8 * fresh * (1.0 - fresh)) * (1.0 - 0.45 * wall);
                }
                else open *= FleeceShade(p);

                // The hair of the hoof grows up among it, as in Wool.shader.
                float2 toHair = HoofHair(p);
                [branch] if (min(toHair.x, toHair.y) < 2.5)
                {
                    float gone = shorn.r;
                    HairAmong(p, lerp(toHair.y, toHair.x, gone), lerp(0.45, 1.8, gone), lerp(0.35, 0.80, gone), dist, albedo);
                }

                Light L = GetMainLight(TransformWorldToShadowCoord(p));
                L.color = ShornSun(L.color, fresh, bare);
                L.shadowAttenuation *= CloudShadow(p);
                float3 ambient = FleeceAmbient(n);
                ambient = ShornAmbient(ambient, L.color * L.shadowAttenuation, L.color, fresh, bare);
                float3 col = FleeceCream(FleeceLit(albedo, n, V, L.direction, L.color * L.shadowAttenuation, ambient, open), fresh, bare);
                col = Haze(col, i.positionWS);
                col = FleeceGlow(col, p, left, n, V, glow, locks.height);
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
            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float2 uv : TEXCOORD0; };
            struct ShadowV { float4 positionCS : SV_POSITION; float3 positionWS : TEXCOORD0; };
            ShadowV vertShadow(Attributes v)
            {
                float3 wp = Sink(TransformObjectToWorld(v.positionOS.xyz), v.uv.x);
                float3 wn = TransformObjectToWorldNormal(v.normalOS);
                float4 cs = TransformWorldToHClip(ApplyShadowBias(wp, wn, _LightDirection));
                #if UNITY_REVERSED_Z
                    cs.z = min(cs.z, UNITY_NEAR_CLIP_VALUE);
                #else
                    cs.z = max(cs.z, UNITY_NEAR_CLIP_VALUE);
                #endif
                ShadowV o; o.positionCS = cs; o.positionWS = wp;
                return o;
            }
            half4 fragShadow(ShadowV i) : SV_Target { if (InWindow(i.positionWS)) discard; return 0; }
            ENDHLSL
        }
    }
}
