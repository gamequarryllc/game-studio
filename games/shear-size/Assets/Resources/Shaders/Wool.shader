// Fleece on the cuttable height field (feel spec section 3).
// One base surface displaced from the wool textures, plus shells for the top
// 5 cm of fuzz. Colour comes from how far below the original tip a fragment
// sits, so every cut exposes cleaner wool: grey tip, lanolin, clean white,
// then pink skin through stubble.
Shader "ShearSize/Wool"
{
    Properties
    {
        _LockTex ("Lock mask (R threshold, G distance, B clump id, A clump dome)", 2D) = "white" {}
        _ShellIndex ("Shell index (0 = base)", Float) = 0
        _ShellCount ("Shell count", Float) = 16
        _FuzzLength ("Fuzz length m", Float) = 0.05
        _ClipNear ("Clip inside: 0 none, 1 near rect, 2 mid rect", Float) = 0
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
        float4 _FleeceTipG, _FleeceDeepG; // globals, set from the Fleece material by WorldBuilder
        float _WoolDebug;  // capture only: 1 albedo, 2 far/uncut/farLit, 3 occlusion/back/sheen, 4 normal; magenta = NaN

        TEXTURE2D(_WoolCur);  SAMPLER(sampler_WoolCur);
        TEXTURE2D(_WoolOrig); SAMPLER(sampler_WoolOrig);
        TEXTURE2D(_WoolSkin); SAMPLER(sampler_WoolSkin);
        TEXTURE2D(_LockTex);  SAMPLER(sampler_LockTex);
        float4 _WoolOrigin;   // x0, z0, size, cell
        float4 _WoolNearRect; // xmin, zmin, xmax, zmax of the near patch
        float4 _WoolMidRect;  // the same for the mid ring
        float4 _WoolWindow;   // the loaded part of the moving fine grid (WoolField.Ready)

        #define WOOL_MAX_H 48.0

        float2 WoolUV(float2 xz) { return (xz - _WoolOrigin.xy) / _WoolOrigin.z; }
        // The textures wrap round, so a sample across the window's edge would read the far
        // side of the window (that tore a slit along the edge): keep samples inside.
        float2 InsideUV(float2 xz)
        {
            float c = _WoolOrigin.w * 0.5;
            return WoolUV(clamp(xz, _WoolWindow.xy + c, _WoolWindow.zw - c));
        }
        // Full detail (shells) in the middle of the mid ring, none at its edge.
        float RingDetail(float2 xz)
        {
            float2 a = min(xz - _WoolMidRect.xy, _WoolMidRect.zw - xz);
            return smoothstep(0.0, 3.0, min(a.x, a.y));
        }
        // 0 close up, 1 where the base alone stands for the fleece.
        float FarLook(float3 wp)
        {
            float byDist = 1.0 - smoothstep(6.0, 12.0, distance(wp, _WorldSpaceCameraPos));
            return 1.0 - byDist * RingDetail(wp.xz);
        }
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
            float2 xz = wp.xz;
            float2 uv = InsideUV(xz);
            float cell = _WoolOrigin.w;
            s.cur = HCur(uv);
            s.orig = HOrig(uv);
            float skin = HSkin(uv);
            s.wool = max(s.cur - skin, 0);
            s.fuzz = min(_FuzzLength, s.wool);

            float hx = HCur(InsideUV(xz + float2(cell, 0))) - HCur(InsideUV(xz - float2(cell, 0)));
            float hz = HCur(InsideUV(xz + float2(0, cell))) - HCur(InsideUV(xz - float2(0, cell)));
            s.normalWS = normalize(float3(-hx, 2.0 * cell, -hz));

            s.shellH = shellIndex / max(_ShellCount, 1.0);
            // Where the shells fade out the base rises to the tips, level with the far body.
            float full = 1.0 - FarLook(float3(xz.x, s.cur, xz.y));
            wp.y = s.cur - s.fuzz * full;
            // Shells stand a little taller at grazing angles so outlines go soft.
            float3 toCam = normalize(_WorldSpaceCameraPos - wp);
            float grazing = 1.0 + 0.6 * pow(1.0 - saturate(dot(s.normalWS, toCam)), 2.0);
            wp += s.normalWS * (s.fuzz * s.shellH * grazing * lerp(0.15, 1.0, full));
            // Outside the loaded window the textures hold other tiles: sink out of sight.
            if (any(wp.xz < _WoolWindow.xy - 0.01) || any(wp.xz > _WoolWindow.zw + 0.01)) wp.y = -20.0;
            if (positionOS.y < -0.5) wp.y -= 1.5; // skirt round the whole patch
            s.positionWS = wp;

            s.ao = 1.0;
            if (withAO)
            {
                // Height-field AO: a cell below its neighbours darkens (up to 70%), so a snip reads as a hole.
                float sum = 0;
                float2 r1 = float2(0.09, 0.09);
                float2 r2 = float2(0.30, 0.30);
                sum += HCur(InsideUV(xz + float2( r1.x, 0))) + HCur(InsideUV(xz + float2(-r1.x, 0)));
                sum += HCur(InsideUV(xz + float2(0,  r1.y))) + HCur(InsideUV(xz + float2(0, -r1.y)));
                sum += HCur(InsideUV(xz + float2( r2.x, 0))) + HCur(InsideUV(xz + float2(-r2.x, 0)));
                sum += HCur(InsideUV(xz + float2(0,  r2.y))) + HCur(InsideUV(xz + float2(0, -r2.y)));
                float above = sum / 8.0 - s.cur;
                s.ao = 1.0 - 0.7 * saturate(above / 0.08);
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
            #include "FleeceNoise.hlsl"

            struct Attributes { float4 positionOS : POSITION; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS   : TEXCOORD1;
                float4 data       : TEXCOORD2; // orig, wool, fuzz, ao
                float  fogFactor  : TEXCOORD3;
                float  cutDepth   : TEXCOORD4; // how much has been cut off here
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
                o.cutDepth = max(s.orig - s.cur, 0);
                return o;
            }

            float3 Lin(float3 srgb) { return SRGBToLinear(srgb); }

            // Lock mask read on the plane that faces the surface best, so steep
            // sides do not stretch into streaks.
            float4 Lock(float3 p, float3 n, float2 offset)
            {
                float2 top = p.xz / 0.32 + offset;
                float2 side = (abs(n.x) > abs(n.z) ? p.zy : p.xy) / 0.32 + offset;
                float4 a = SAMPLE_TEXTURE2D(_LockTex, sampler_LockTex, top);
                if (abs(n.y) > 0.75) return a;
                float4 b = SAMPLE_TEXTURE2D(_LockTex, sampler_LockTex, side);
                return lerp(b, a, saturate((abs(n.y) - 0.45) / 0.3));
            }

            half4 frag(Varyings i) : SV_Target
            {
                float orig = i.data.x, wool = i.data.y, fuzz = i.data.z, ao = i.data.w;

                if (_ClipNear > 0.5)
                {
                    float4 r = _ClipNear > 1.5 ? _WoolMidRect : _WoolNearRect;
                    if (i.positionWS.x > r.x && i.positionWS.z > r.y && i.positionWS.x < r.z && i.positionWS.z < r.w)
                        discard;
                }

                if (any(i.positionWS.xz < _WoolWindow.xy - 0.01) || any(i.positionWS.xz > _WoolWindow.zw + 0.01)) discard;
                // Cells that never had wool are meadow: the ground plane shows there.
                float skinH = HSkin(InsideUV(i.positionWS.xz));
                if (orig - skinH < 0.003) discard;

                float3 n = normalize(i.normalWS);
                float dist = distance(i.positionWS, _WorldSpaceCameraPos);
                // Shells fade out toward the mid ring's edge and with distance; there the base takes the far look.
                float far = FarLook(i.positionWS);

                float4 lock = Lock(i.positionWS, n, 0);
                float h = _ShellIndex / max(_ShellCount, 1.0);

                if (_ShellIndex > 0.5)
                {
                    if (fuzz < 0.002 || far >= 1.0) discard;
                    // Each clump leans round in its own direction as it rises: a curl.
                    float turn = h * 4.0 + lock.b * 6.2832;
                    lock = Lock(i.positionWS, n, float2(sin(turn), cos(turn)) * (0.016 / 0.32) * h * h);
                    // Rounded lock tips (fleece tips bunch, they are not blades of grass).
                    float taper = saturate(1.0 - lock.g);
                    float threshold = lerp(0.55, 1.0, lock.r * sqrt(taper)) * lerp(0.2, 1.0, lock.a) * (1.0 - far);
                    clip(threshold - h);
                }

                // Depth below the original tip decides the layer.
                float d = min(max(orig - i.positionWS.y, 0), i.cutDepth + fuzz + 0.035);
                float3 tipA = Lin(float3(0.690, 0.650, 0.570));   // weathered cream (critic pass: tan read as sand)
                float3 tipB = Lin(float3(0.600, 0.565, 0.495));
                float3 lanA = Lin(float3(0.725, 0.690, 0.605));   // lanolin: only just warmer than the clean wool (it glowed yellow)
                float3 lanB = Lin(float3(0.735, 0.710, 0.645));
                float3 clean = Lin(float3(0.745, 0.728, 0.680));  // brighter blooms in full sun: a snip read as a glowing ball
                float3 skinC = Lin(float3(0.851, 0.659, 0.596));  // #D9A898

                float3 tip = lerp(tipA, tipB, smoothstep(0.3, 0.8, lock.b));
                float3 lan = lerp(lanA, lanB, saturate((d - 0.03) / 0.05));
                float3 albedo = lerp(tip, lan, smoothstep(0.028, 0.045, d));
                albedo = lerp(albedo, clean, smoothstep(0.075, 0.095, d));
                // Cut faces show fibre: the staple ends break up the colour (a smooth face read as a lamp).
                float cutFace = smoothstep(0.03, 0.06, d);
                albedo *= lerp(1.0, lerp(0.74, 1.04, saturate(lock.r * (1.0 - 0.5 * lock.g))), cutFace);

                // Dirt: tips near the ground are muddy; big faint stains elsewhere.
                float tipLayer = 1.0 - smoothstep(0.03, 0.05, d);
                float dirt = 1.0 - smoothstep(0.05, 0.25, i.positionWS.y - skinH);
                albedo = lerp(albedo, Lin(float3(0.369, 0.325, 0.251)), 0.22 * dirt * tipLayer);
                albedo *= 1.0 + 0.3 * (FleeceNoise3(i.positionWS * 0.4) - 0.5) * tipLayer;

                // The base seen from afar stands in for the shells it no longer draws.
                float uncut = 1.0 - smoothstep(0.02, 0.05, i.cutDepth);
                float crevice = 1.0; float3 farN = n, farAlbedo = albedo;
                if (far * uncut > 0.001)
                {
                    float3 nl = n;
                    crevice = FleeceFarSurface(i.positionWS, nl, dist);
                    // Close by, the clumps still show as a fine grain; it averages to 1.
                    crevice *= lerp(1.0, lerp(0.91, 1.04, lock.a), 1.0 - smoothstep(4.0, 16.0, dist));
                    farN = nl;
                    // Exactly the far body's colour (FleeceFar.shader), so the patch edge has no seam.
                    farAlbedo = lerp(_FleeceTipG.rgb, _FleeceDeepG.rgb, FleeceMottle(i.positionWS));
                }

                // Stubble over skin where almost nothing is left.
                float stubble = (1.0 - smoothstep(0.008, 0.015, wool)) * saturate(i.cutDepth / 0.01); // only where cut, not at a natural edge
                float stubbleWhite = step(0.5, lock.r) * 0.35;
                float3 stubbleCol = lerp(skinC, clean, stubbleWhite) * (0.90 + 0.18 * lock.r);
                albedo = lerp(albedo, stubbleCol, stubble);

                float3 V = normalize(GetWorldSpaceViewDir(i.positionWS));
                float4 sc = TransformWorldToShadowCoord(i.positionWS);
                Light L = GetMainLight(sc);
                float shadow = L.shadowAttenuation * CloudShadow(i.positionWS);

                float wrapped = saturate((dot(n, L.direction) + 0.5) / 1.5);
                float tipMask = (1.0 - smoothstep(0.02, 0.05, d)) * saturate(fuzz / 0.02);
                float back = pow(saturate(dot(V, -L.direction)), 2.0) * 1.2 * tipMask;
                float sheen = pow(1.0 - saturate(dot(n, V)), 4.0) * 0.25 * (1.0 - stubble);
                float farLit = far * uncut; // the shells take it too, so they melt into the base

                float shellAO = lerp(1.0, lerp(0.35, 1.0, pow(h, 1.5)), saturate(fuzz / 0.02));
                // Between the clumps it is darker.
                shellAO *= lerp(1.0, lerp(0.7, 1.0, lock.a), saturate(fuzz / 0.02) * (1.0 - far));
                float occlusion = shellAO * ao;

                // Sky ambient, warmed by light bounced off the meadow and the fleece.
                float3 ambient = SampleSH(n) * float3(1.04, 1.0, 0.92);
                // Down in a hole the walls block most of the sun as well as the sky.
                float3 light = L.color * shadow;
                float3 col = albedo * (light * wrapped * 0.72 * lerp(1.0, occlusion, 0.7) + ambient * 0.8) * occlusion;
                col += albedo * light * back * 0.6;
                col += sheen * albedo * (ambient + light * 0.5) * occlusion;
                // Far away and uncut, light it exactly like FleeceFar.shader.
                if (farLit > 0.001)
                    col = lerp(col, FleeceFarLit(farAlbedo, farN, V, L.direction, light, ambient, crevice), farLit);

                col = MixFog(col, i.fogFactor);
                if (_WoolDebug > 0.5)
                {
                    if (_WoolDebug < 1.5) col = albedo;
                    else if (_WoolDebug < 2.5) col = float3(far, uncut, farLit);
                    else if (_WoolDebug < 3.5) col = float3(occlusion, back, sheen);
                    else col = n * 0.5 + 0.5;
                    if (any(isnan(col)) || any(isinf(col))) col = float3(1, 0, 1);
                }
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
