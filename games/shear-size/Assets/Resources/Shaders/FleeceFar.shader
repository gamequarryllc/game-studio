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

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float2 uv : TEXCOORD0; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                float4 slow : TEXCOORD2;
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
                FleeceDetail locks = (FleeceDetail)0;
                float3 dx = ddx(p), dy = ddy(p);
                float3 V = normalize(GetWorldSpaceViewDir(p));
                [branch] if (dist < 60.0) locks = FleeceLocks(p, dx, dy, w, n0, V, dist, i.slow);
                float tone;
                float open = FleeceSurface(p, dx, dy, n, dist, w, locks, i.slow, tone);
                float3 albedo = FleeceColor(i.slow, tone);
                // Shorn ground: clean short wool, smooth, bright, with a shaded edge where the uncut wool stands over it.
                // The map is coarse, so the wool itself breaks up its edge: whole clumps stand or are gone.
                float fresh = 0.0, wall = 0.0;
                [branch] if (max(ShornAt(p).g, max(ShornAt(p + float3(1.5, 0, 1.5)).g, ShornAt(p - float3(1.5, 0, 1.5)).g)) > 0.0)
                {
                    float3 q = p + (float3(FleeceNoise3(p * 0.9), 0.5, FleeceNoise3(p * 0.9 + 17.0)) - 0.5) * 1.1;
                    float torn = (FleeceNoise3(p * 2.6 + 5.0) - 0.5) * 0.6 + (locks.height - 0.5) * 0.35 * step(dist, 60.0);
                    float cut = max(ShornAt(q).g, max(ShornAt(q + float3(0.5, 0, 0.5)).g, ShornAt(q - float3(0.5, 0, 0.5)).g)); // a stripe is thin from here
                    fresh = smoothstep(0.16, 0.50, cut + torn * saturate(cut * 6.0));
                    float3 sun = GetMainLight().direction;
                    wall = saturate(cut - ShornAt(q + float3(sun.x, 0, sun.z) * 1.6).g) * fresh; // the uncut wool shades the floor
                }
                albedo = lerp(albedo, _FleeceCutG.rgb * float3(1.0, 0.97, 0.91) * (1.0 + tone * 0.4), fresh);
                n = normalize(lerp(n, n0, fresh * 0.6));
                open = lerp(open * FleeceShade(p), 0.84 * lerp(0.86, 1.06, saturate(open)), fresh) * (1.0 - 0.8 * fresh * (1.0 - fresh)) * (1.0 - 0.45 * wall);

                // The hair of the hoof grows up among it, as in Wool.shader.
                float2 toHair = HoofHair(p);
                [branch] if (min(toHair.x, toHair.y) < 2.5)
                {
                    float gone = ShornAt(p).r;
                    albedo = lerp(albedo, HOOF_HAIR, HairAmong(p, lerp(toHair.y, toHair.x, gone), lerp(0.45, 1.8, gone), lerp(0.35, 0.80, gone), dist) * 0.98);
                }

                Light L = GetMainLight(TransformWorldToShadowCoord(p));
                L.shadowAttenuation *= CloudShadow(p);
                float3 ambient = SampleSH(n) * float3(1.04, 1.0, 0.92);
                float3 col = FleeceCream(FleeceLit(albedo, n, V, L.direction, L.color * L.shadowAttenuation, ambient, open), fresh, 0.88);
                col = Haze(col, i.positionWS);
                col = FleeceGlow(col, p, smoothstep(0.12, 0.45, 1.0 - ShornAt(p).r), n, V);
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
