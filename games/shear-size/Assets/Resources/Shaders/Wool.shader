// Fleece on the cuttable height field (feel spec section 3).
// One base surface displaced from the wool textures, plus shells that raise the curled
// locks of Fleece.hlsl. Uncut wool is weathered and dingy, exactly like the far body;
// a cut opens clean, bright, short wool with a puffed lip of uncut locks along its edge.
Shader "ShearSize/Wool"
{
    Properties
    {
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
            float _ShellIndex;
            float _ShellCount;
            float _FuzzLength;
            float _ClipNear;
        CBUFFER_END
        float _WoolDebug;  // capture only: 1 albedo, 2 far/fresh/lip, 3 openness, 4 normal; magenta = NaN

        TEXTURE2D(_WoolCur);  SAMPLER(sampler_WoolCur);
        TEXTURE2D(_WoolOrig); SAMPLER(sampler_WoolOrig);
        TEXTURE2D(_WoolSkin); SAMPLER(sampler_WoolSkin);
        float4 _WoolOrigin;   // x0, z0, size, cell
        float4 _WoolNearRect; // xmin, zmin, xmax, zmax of the near patch
        float4 _WoolMidRect;  // the same for the mid ring

        #include "FleeceNoise.hlsl"
        #include "FleeceBody.hlsl" // _WoolWindow: the loaded part of the moving fine grid (WoolField.Ready)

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
            float foot;  // 1 on cut wool right under the uncut wall
            float fresh; // 1 where the wool has been cut
            float lip;   // 1 on uncut wool right beside a cut
        };

        WoolSurface Displace(float3 positionOS, float shellIndex, bool withAO)
        {
            WoolSurface s;
            float3 wp = TransformObjectToWorld(positionOS);
            float2 xz = wp.xz;
            float cell = _WoolOrigin.w, ground = HSkin(InsideUV(xz));
            // The more of the wool round here is gone, the more ragged the rest: a snip in deep fleece stays where it was made.
            float ragged = smoothstep(0.12, 0.60, ShornAt(wp).r) * smoothstep(0.02, 0.30, ground); // and the hem on the grass stays a hem
            xz += 0.10 * ragged * Frayed(xz);
            float2 uv = InsideUV(xz);
            float skin = HSkin(uv), settle = ground - skin; // the wool of there on the skin of here
            s.cur = HCur(uv);
            s.orig = HOrig(uv);
            s.wool = max(s.cur - skin, 0);
            float gone = s.orig - s.cur;
            s.fresh = smoothstep(0.008, 0.02, gone);
            // Where the wool was thin to begin with, all of it gone is a cut too (it stayed as dark specks).
            s.fresh = max(s.fresh, step(0.0012, gone) * smoothstep(0.5, 0.95, gone / max(s.orig - skin - 0.004, 0.0015)));
            // Beside a cut the uncut locks lose their neighbours' support and puff up into a lip.
            // From far off a stripe is narrower than it looks, so it takes in the wool beside it.
            float away = smoothstep(10.0, 28.0, distance(float3(xz.x, s.cur, xz.y), _WorldSpaceCameraPos));
            float reach = lerp(0.11, 0.62, away), beside = 0, gaps = 0;
            for (int k = 0; k < 4; k++)
            {
                float2 o = (k & 1 ? reach : -reach) * (k & 2 ? float2(1, 0.4) : float2(-0.4, 1));
                float2 u2 = InsideUV(xz + o);
                float cutHere = smoothstep(0.02, 0.07, HOrig(u2) - HCur(u2));
                beside = max(beside, cutHere); gaps += 0.25 * cutHere;
            }
            s.fresh = max(s.fresh, beside * away);
            s.lip = beside * (1.0 - s.fresh);
            // Locks with nothing to lean on slump outward: the rim of a patch is lower, in tufts, and rounded at its corners.
            float slump = ragged * gaps * (1.0 - away) * (1.0 - s.fresh) * (0.45 + 0.22 * Frayed(xz * 1.3).x) * s.wool;
            s.wool -= slump; s.cur += settle - slump; s.orig += settle;
            s.fuzz = min(_FuzzLength * lerp(1.0, 0.28, s.fresh), s.wool); // cut wool is short, even stubble

            float hx = HCur(InsideUV(xz + float2(cell, 0))) - HCur(InsideUV(xz - float2(cell, 0)));
            float hz = HCur(InsideUV(xz + float2(0, cell))) - HCur(InsideUV(xz - float2(0, cell)));
            s.normalWS = normalize(float3(-hx, 2.0 * cell, -hz));

            s.shellH = shellIndex / max(_ShellCount, 1.0);
            // Where the shells fade out the base rises to the tips, level with the far body.
            float full = 1.0 - FarLook(float3(xz.x, s.cur, xz.y));
            wp.y = s.cur - s.fuzz * full + 0.03 * s.lip;
            // Shells stand a little taller at grazing angles so outlines go soft.
            float3 toCam = normalize(_WorldSpaceCameraPos - wp);
            float grazing = 1.0 + 0.6 * pow(1.0 - saturate(dot(s.normalWS, toCam)), 2.0);
            wp += s.normalWS * (s.fuzz * s.shellH * grazing * lerp(0.15, 1.0, full));
            // Outside the loaded window the textures hold other tiles: sink out of sight.
            if (any(wp.xz < _WoolWindow.xy - 0.01) || any(wp.xz > _WoolWindow.zw + 0.01)) wp.y = -20.0;
            if (positionOS.y < -0.5) wp.y -= 1.5; // skirt round the whole patch
            s.positionWS = wp;

            s.ao = 1.0; s.foot = 0.0;
            if (withAO)
            {
                // Height-field AO: a cell below its neighbours darkens, so a snip reads as a hollow.
                // The shadow line at the foot of the wall is a hand wide close by, and wider from afar, where a hand is no longer seen.
                float2 r1 = lerp(0.09, 0.28, smoothstep(5.0, 18.0, distance(wp, _WorldSpaceCameraPos)));
                float2 r2 = float2(0.30, 0.30);
                float4 by = float4(HCur(InsideUV(xz + float2(r1.x, 0))), HCur(InsideUV(xz + float2(-r1.x, 0))), HCur(InsideUV(xz + float2(0, r1.y))), HCur(InsideUV(xz + float2(0, -r1.y))));
                float sum = dot(by, 1.0);
                // On a slope one neighbour always stands higher: only what the opposite one does not explain is a wall.
                float2 wall = max(by.xz, by.yw) + min(by.xz, by.yw) + 2.0 * (settle - s.cur);
                s.foot = s.fresh * saturate(4.0 - 4.0 * gaps) * smoothstep(0.03, 0.14, max(wall.x, wall.y)); // not in a fold of bare skin
                sum += HCur(InsideUV(xz + float2( r2.x, 0))) + HCur(InsideUV(xz + float2(-r2.x, 0)));
                sum += HCur(InsideUV(xz + float2(0,  r2.y))) + HCur(InsideUV(xz + float2(0, -r2.y)));
                float above = sum / 8.0 + settle - s.cur;
                // Wool is bright inside: light bounces round a hole, so it is shaded, not black.
                s.ao = 1.0 - 0.42 * saturate(above / 0.16);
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

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            #include "Fleece.hlsl"

            struct Attributes { float4 positionOS : POSITION; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS   : TEXCOORD1;
                float4 data       : TEXCOORD2; // orig, wool, fuzz, ao
                float4 cut        : TEXCOORD4; // fresh, lip, metres to the hair of the hoof, foot of the wall
                float4 slow       : TEXCOORD3;
            };

            Varyings vert(Attributes v)
            {
                WoolSurface s = Displace(v.positionOS.xyz, _ShellIndex, true);
                Varyings o;
                o.positionWS = s.positionWS;
                o.normalWS = s.normalWS;
                o.positionCS = TransformWorldToHClip(s.positionWS);
                o.data = float4(s.orig, s.wool, s.fuzz, s.ao);
                float2 hair = HoofHair(s.positionWS);
                o.cut = float4(s.fresh, s.lip, lerp(hair.x, hair.y, saturate(s.wool / max(s.orig - s.cur + s.wool, 0.01))), s.foot);
                o.slow = FleeceSlow(s.positionWS);
                return o;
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
                FadeByEye(i.positionWS, i.positionCS.xy);
                float skinH = HSkin(InsideUV(i.positionWS.xz));
                if (orig - skinH < 0.003) discard;
                EndAtGrass(i.positionWS, skinH, wool);

                float3 n0 = normalize(i.normalWS), n = n0;
                float3 p = i.positionWS;
                float dist = distance(p, _WorldSpaceCameraPos);
                float far = FarLook(p), fresh = saturate((i.cut.x - 0.5) * 2.2 + 0.5); // a cut has an edge, not a blend
                float h = _ShellIndex / max(_ShellCount, 1.0);
                float3 w = FleeceWeights(n0);

                float3 dx = ddx(p), dy = ddy(p);
                float3 V = normalize(_WorldSpaceCameraPos - p), sun = GetMainLight().direction;
                FleeceDetail locks = (FleeceDetail)0;
                [branch] if (fresh >= 1.0) { }
                else if (_ShellIndex < 0.5 && far > 0.0)
                {
                    locks = FleeceLocks(p, dx, dy, w, n0, V, dist, i.slow);
                }
                else locks = FleeceSample(p, dx, dy, w, FLEECE_TILE);
                // Cut wool: the same fibres, clipped short, so the pattern is finer.
                FleeceDetail stub = (FleeceDetail)0;
                // Down to the skin there is only stubble on pink skin.
                Shorn skin = (Shorn)0; float bare = ShornBare(wool);
                [branch] if (fresh > 0.0 && bare < 1.0) stub = FleeceSample(p + 0.21, dx, dy, w, 0.19);
                [branch] if (fresh > 0.0 && bare > 0.0) skin = ShornSkin(p, dx, dy, w, n0, V, sun, dist, i.slow);
                float height = lerp(locks.height, lerp(0.45 + 0.55 * stub.height, skin.stubble, bare), fresh);

                if (_ShellIndex > 0.5)
                {
                    if (fuzz < 0.002 || far >= 1.0) discard;
                    // The locks sink into the base with a dither, so no line shows where they end.
                    float dither = InterleavedGradientNoise(i.positionCS.xy, 0);
                    float sink = saturate((1.0 - far) * 1.4 - 0.4 * dither), slice = 1.0 / _ShellCount, at = h + (dither - 0.5) * 0.35 * slice;
                    bool inside = height * sink >= at;
                    // Seen along the wool, the layers come apart into thin lines. There, follow the line of
                    // sight down to the next layer: a lock standing in that gap is drawn on this one.
                    float facing = saturate(dot(n0, V));
                    [branch] if (!inside && facing < 0.7 && fresh < 0.5)
                    {
                        float gap = fuzz * slice * (1.0 + 0.6 * (1.0 - facing) * (1.0 - facing));
                        float run = min(gap / max(facing, 0.04), 0.28), drop = saturate(run * facing / gap) * slice;
                        int steps = run > 0.05 ? 6 : 3;
                        [loop] for (int k = 1; k <= steps && !inside; k++)
                        {
                            float t = (k - 0.5 * dither) / steps;
                            FleeceDetail d = FleeceSample(p - V * run * t, dx, dy, w, FLEECE_TILE);
                            if (d.height * sink >= at - drop * t) { inside = true; locks = d; height = d.height; }
                        }
                    }
                    [branch] if (!inside) { discard; return 0; }
                }

                float tone = 0.0, open = 1.0;
                [branch] if (fresh < 1.0) open = FleeceSurface(p, dx, dy, n, dist, w, locks, i.slow, tone) * lerp(FleeceShade(p), 1.0, fresh);
                // The sides of a lock, below its top, get less light.
                open *= lerp(1.0, lerp(0.72, 1.0, saturate(1.0 - (height - h) * 1.6)), (1.0 - far) * step(0.5, _ShellIndex));
                float3 albedo = FleeceColor(i.slow, tone);
                // Muddy tips by the ground.
                float dirt = 1.0 - smoothstep(0.04, 0.22, p.y - skinH);
                albedo = lerp(albedo, SRGBToLinear(float3(0.369, 0.325, 0.251)), 0.25 * dirt);
                albedo *= 1.0 - 0.20 * i.cut.y; // the weathered tips along a cut, against the clean wool below them

                // The cut: clean and bright, short crimped fibre, warmer where it is down to the last stubble.
                float fine = 1.0 - smoothstep(6.0, 18.0, dist);
                float3 cutCol = _FleeceCutG.rgb * lerp(float3(0.95, 0.90, 0.83), 1.0, smoothstep(0.006, 0.03, wool));
                cutCol = lerp(cutCol * (1.0 + 0.10 * stub.tone * fine), skin.albedo, bare);
                float3 g = lerp(stub.slope * 0.8 * fine, skin.slope, bare); g -= n0 * dot(g, n0);
                n = normalize(lerp(n, normalize(n0 - g), fresh));
                albedo = lerp(albedo, cutCol, fresh);
                open = lerp(open, 0.92 * lerp(lerp(1.0, lerp(0.58, 1.22, smoothstep(0.2, 0.8, stub.height)), fine), skin.open, bare), fresh) * lerp(ao, lerp(1.0, ao, 0.45) * lerp(1.0, 0.45, i.cut.w * smoothstep(0.30, 0.60, n0.y)), fresh);

                // By the hoof the short dark hair of the leg grows up among it: far into the stubble, a little into the wool.
                float hair = 0.0, band = lerp(0.45, 1.8, fresh);
                [branch] if (i.cut.z < min(band * 1.6, 2.5))
                {
                    hair = 0.98 * HairAmong(p, i.cut.z, band, lerp(0.35, 0.80, fresh), dist);
                    albedo = lerp(albedo, HOOF_HAIR, hair);
                }

                Light L = GetMainLight(TransformWorldToShadowCoord(p));
                L.color = ShornSun(L.color, fresh * (1.0 - hair), bare);
                float3 light = L.color * L.shadowAttenuation * CloudShadow(p);
                float3 ambient = SampleSH(n) * float3(1.04, 1.0, 0.92);
                ambient = ShornAmbient(ambient, light, L.color, fresh * (1.0 - hair), bare);
                float3 col = FleeceCream(FleeceLit(albedo, n, V, L.direction, light, ambient, open), fresh, bare);

                col = Haze(col, i.positionWS);
                col = FleeceGlow(col, p, smoothstep(0.012, 0.05, wool), n, V);
                if (_WoolDebug > 0.5)
                {
                    if (_WoolDebug < 1.5) col = albedo;
                    else if (_WoolDebug < 2.5) col = float3(far, fresh, i.cut.y);
                    else if (_WoolDebug < 3.5) col = open * 0.5;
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
