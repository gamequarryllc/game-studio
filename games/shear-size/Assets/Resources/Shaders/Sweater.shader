// The giant sweater of the ending (tools/blender/sweater.py, Play/Ending.cs): stockinette
// in oatmeal yarn, 2 x 2 ribbing at the hem, cuff and neck, a Fair Isle band round the yoke.
// No textures: every stitch is drawn from the mesh's UVs (metres: u across the stitches, v up
// them). A stitch is 1.5 m wide, so the Vs read from 150 m; as they shrink under a few pixels
// they melt into the wales (the "ribbed" look of knit from far away), then into plain cloth.
// Vertex colour: R ribbing, G shade, B the rolled welts, A metres in from the edge (0.25 + d / 8).
// While it comes down (_FALLING) the vertices hang it in the air: over a line along the spine, its sides in pleats and
// its ends drooping, and from there it opens out over the back until it is worn. _Shell is the height of the worn shell,
// which nothing of it goes below.
Shader "ShearSize/Sweater"
{
    Properties
    {
        _YarnColor ("Yarn", Color) = (0.60, 0.585, 0.53, 1)
        _TrimColor ("Welts and band, first colour", Color) = (0.36, 0.065, 0.045, 1)
        _InkColor ("Band, second colour", Color) = (0.055, 0.085, 0.15, 1)
        _Stitch ("Stitch width and height, relief of plain knit and of ribbing (m)", Vector) = (1.5, 1.2, 0.28, 0.45)
        _Bands ("First row of the yoke band and of the hem band", Vector) = (119, 13, 0, 0)
        _Rim ("Fuzz lit from behind", Float) = 1
        [NoScaleOffset] _Shell ("Height of the worn shell", 2D) = "black" {}
        _ShellMap ("Its first corner, and one over its size (m)", Vector) = (0, 0, 1, 1)
        _Fall ("Metres up, how far opened out, seconds", Vector) = (0, 1, 0, 0)
        _Cull ("Sides left out: 2 the inside, 0 neither", Float) = 2
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        CBUFFER_START(UnityPerMaterial)
            float4 _YarnColor;
            float4 _TrimColor;
            float4 _InkColor;
            float4 _Stitch;
            float4 _Bands;
            float _Rim;
            float4 _ShellMap;
            float4 _Fall;
        CBUFFER_END

        #ifdef _FALLING
        TEXTURE2D(_Shell); SAMPLER(sampler_Shell);
        float Shell(float2 p) { return SAMPLE_TEXTURE2D_LOD(_Shell, sampler_Shell, (p - _ShellMap.xy + 0.5) * _ShellMap.zw, 0).r; }

        // The body of it: where the point of the shell over (x, z) hangs, on its way down.
        float3 HangBody(float2 p)
        {
            float high = _Fall.x, time = _Fall.z, w = Shell(p), ridge = max(w, Shell(float2(clamp(p.x, -78.0, 72.0), 0.0)));
            float a = length(float2(p.y, ridge - w));                 // the way out from the spine, along the cloth
            float across = 27.0 * (1.0 - exp(-a / 27.0)), down = a - across;
            float ends = max(0.0, abs(min(p.x, 72.0) - 4.0) - 25.0), loose = smoothstep(14.0, 46.0, a);
            float pleat = p.x * 0.27 + 1.6 * sin(p.x * 0.09 + 1.0);
            across += (sin(pleat + 0.5 * sin(time * 2.1)) * 3.0 + sin(pleat * 2.3 + 2.0) * 0.8) * loose;
            down += ends * ends * 0.007 + sin(time * 2.7 - a * 0.10 + p.x * 0.03) * 1.4;
            float3 air = float3(4.0 + (p.x - 4.0) * (1.0 - 0.10 * saturate(ends / 50.0)), high + ridge - down, across * (p.y < 0.0 ? -1.0 : 1.0));
            air.x -= max(0.0, p.x - 62.0) * 0.62 * smoothstep(24.0, 36.0, -p.y);   // the flap over the far knee hangs folded back, clear of the horn
            // The spine is down first, and the sides swing out after it.
            float k = saturate(_Fall.y * 1.22 - 0.22 * saturate(a / 70.0)); k = k * k * (3.0 - 2.0 * k);
            float3 q = lerp(air, float3(p.x, high + w, p.y), k);
            q.y = max(q.y, Shell(q.xz) + 0.025 * a * (1.0 - k));   // where it lies double the hem is on top
            return q;
        }

        // The same with the sleeve, which swings on the shoulder in one piece: it dangles while there is room under it, more
        // toward the cuff, and is laid out along the foreleg as the shoulder comes down.
        static const float2 Shoulder = float2(62.0, 45.0);
        float3 Hang(float2 p)
        {
            float3 q = HangBody(p);
            float sleeve = smoothstep(56.0, 70.0, p.x) * smoothstep(31.0, 37.0, p.y);
            if (sleeve > 0.0)
            {
                float w0 = Shell(Shoulder), along = p.x - Shoulder.x, far = saturate(along / 44.0);
                float3 at = HangBody(Shoulder); float room = max(0.0, at.y - w0);
                float turn = min(1.0, asin(min(1.0, room / 60.0))) + 0.05 * sin(_Fall.z * 2.3) * saturate(room / 12.0);
                float swing = turn * (0.55 + 0.45 * far), tilt = turn * (0.55 + 0.90 * far), s, c, s1, c1;
                sincos(swing, s, c); sincos(tilt, s1, c1);
                float up = Shell(p) - w0;
                float3 arm = float3(at.x + along * c + up * s1, at.y - along * s + up * c1, max(at.z, 33.0) + (p.y - Shoulder.y));
                arm.y = max(arm.y, Shell(arm.xz));
                q = lerp(q, arm, sleeve);
            }
            return q - float3(0.0, _Fall.x, 0.0);
        }

        void Drape(inout float3 pos, inout float3 nrm, inout float3 tan, float welt)
        {
            // The rolled welts go along with the cloth just inside them.
            float neck = 76.0 + 17.0 * smoothstep(-20.0, -29.0, pos.z);
            float2 p = float2(clamp(pos.x, -85.0, pos.z > 30.0 ? 104.0 : pos.z < -29.0 ? 200.0 : neck), pos.z);
            const float e = 1.5;
            float w = Shell(p), side = p.y < 0.0 ? -e : e;            // outward, so that no difference is taken across the spine
            float3 at = Hang(p), dx = Hang(p + float2(-e, 0.0)) - at, dz = Hang(p + float2(0.0, side)) - at;
            float3 rx = float3(-e, Shell(p + float2(-e, 0.0)) - w, 0.0), rz = float3(0.0, Shell(p + float2(0.0, side)) - w, side);
            float turn = side > 0.0 ? 1.0 : -1.0;
            float3 n = normalize(cross(dx, dz) * turn + 1e-5), n0 = normalize(cross(rx, rz) * turn);
            // A welt keeps its round section and turns with the cloth.
            float3 off = pos - float3(p.x, w, p.y), ax = normalize(-dx), az = normalize(dz * turn);
            float loose = 1.0 - smoothstep(0.80, 1.0, _Fall.y);
            pos = at + lerp(off, ax * off.x + n * off.y + az * off.z, loose);
            nrm = normalize(lerp(n + nrm - n0, ax * nrm.x + n * nrm.y + az * nrm.z, loose * step(0.5, welt)));
            tan = normalize(lerp(tan, dz * turn, 0.9) + 1e-5);
        }
        #endif
        ENDHLSL

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            Cull [_Cull]
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE _MAIN_LIGHT_SHADOWS_SCREEN
            #pragma multi_compile_local _ _FALLING
            #pragma multi_compile_fragment _ _SHADOWS_SOFT _SHADOWS_SOFT_LOW _SHADOWS_SOFT_MEDIUM _SHADOWS_SOFT_HIGH
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float4 tangentOS : TANGENT; float2 uv : TEXCOORD0; float4 color : COLOR; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                float3 tangentWS : TEXCOORD2;
                float3 positionOS : TEXCOORD3;
                float2 uv : TEXCOORD4;
                float4 color : TEXCOORD5;
            };

            #include "FleeceNoise.hlsl"

            Varyings vert(Attributes v)
            {
                Varyings o;
                float3 pos = v.positionOS.xyz, nrm = v.normalOS, tan = v.tangentOS.xyz;
                #ifdef _FALLING
                Drape(pos, nrm, tan, v.color.b);
                #endif
                o.positionWS = TransformObjectToWorld(pos);
                o.normalWS = TransformObjectToWorldNormal(nrm);
                o.tangentWS = TransformObjectToWorldDir(tan);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.positionOS = v.positionOS.xyz;
                o.uv = v.uv;
                o.color = v.color;
                return o;
            }

            // One leg of a stitch's V: a strand of yarn leaning out from the middle of the wale
            // as it climbs, and tucking under the next row. a: distance from the wale's centre,
            // bb: rows up from where the strand starts. x: height 0..1, y: the twist of the plies.
            float2 KnitLeg(float a, float bb)
            {
                float d = (a - (0.10 + 0.28 * bb)) / 0.245;
                float dome = sqrt(saturate(1.0 - d * d));
                float ends = smoothstep(-0.05, 0.25, bb) * (1.0 - smoothstep(1.05, 1.45, bb));
                float twist = 0.5 + 0.5 * sin(6.2832 * (bb * 5.0 + d * 0.9));
                float h = dome * lerp(0.30, 1.0, ends) * (1.0 - smoothstep(1.25, 1.5, bb)) * (0.88 + 0.12 * twist);
                return float2(h, twist);
            }

            // Height of the knit at st (in stitches). fade: x the Vs, y the wales, z the ribs
            // can still be told apart at this distance. x: height 0..1, y: twist.
            float2 KnitHeight(float2 st, float rib, float3 fade)
            {
                float a = abs(frac(st.x) - 0.5), b = frac(st.y);
                float2 l0 = KnitLeg(a, b), l1 = KnitLeg(a, b + 1.0);
                float2 v = l0.x > l1.x ? l0 : l1;
                float wale = 1.0 - smoothstep(0.26, 0.50, a);
                float plain = lerp(0.62, lerp(0.10 + 0.78 * wale, v.x, fade.x), fade.y);
                // 2 x 2 rib: two wales of knit stand up, two of purl (rows of bumps) lie back.
                float q = frac(st.x * 0.25);
                float up = smoothstep(0.0, 0.06, q) * (1.0 - smoothstep(0.50, 0.56, q));
                float bump = sqrt(saturate(1.0 - (b - 0.5) * (b - 0.5) / 0.18)) * (0.72 + 0.28 * cos(6.2832 * st.x));
                float purl = 0.06 + 0.34 * lerp(0.55, bump, fade.x);
                float ribbed = lerp(0.50, lerp(purl, 0.42 + 0.58 * plain, up), fade.z);
                return float2(lerp(plain, ribbed, rib), v.y);
            }

            // The colour of the yarn in one stitch (cell: its column and row).
            float3 YarnAt(float2 cell, float welt)
            {
                float3 yarn = _YarnColor.rgb;
                float c2 = cell.x - 2.0 * floor(cell.x * 0.5);
                float c10 = cell.x - 10.0 * floor(cell.x * 0.1);
                // The yoke band, 17 rows: line, dots, a row of diamonds, dots, line.
                float r = cell.y - _Bands.x;
                if (r > -0.5 && r < 16.5)
                {
                    float cx = abs(c10 - 5.0), cy = abs(r - 8.0), s = cx + cy;
                    if (cy > 7.5) yarn = _TrimColor.rgb;
                    else if (cy > 5.5 && cy < 6.5) yarn = c2 < 0.5 ? _InkColor.rgb : yarn;
                    else if (cy < 4.5)
                    {
                        if (s < 1.5) yarn = _TrimColor.rgb;
                        else if (abs(s - 3.0) < 0.5) yarn = _InkColor.rgb;
                        else if (cx > 4.5 && cy < 1.5) yarn = _InkColor.rgb;
                    }
                }
                // Above the hem's ribbing: a line and a row of dots.
                float rh = cell.y - _Bands.y;
                if (abs(rh) < 0.5) yarn = _TrimColor.rgb;
                else if (abs(rh - 2.0) < 0.5) yarn = c2 < 0.5 ? _InkColor.rgb : yarn;
                return lerp(yarn, _TrimColor.rgb, welt);
            }

            half4 frag(Varyings i, bool outside : SV_IsFrontFace) : SV_Target
            {
                #ifdef _FALLING
                clip(i.color.a - 0.25);
                #endif
                float3 p = i.positionWS, q = i.positionOS;
                float3 ng = normalize(i.normalWS) * (outside ? 1.0 : -1.0);
                float3 t = normalize(i.tangentWS - ng * dot(i.tangentWS, ng));
                float3 bt = cross(ng, t);
                float rib = step(0.5, i.color.r), welt = step(0.5, i.color.b);

                float2 st = i.uv / _Stitch.xy;
                float2 fw = fwidth(st);                       // stitches per pixel
                float fwMax = max(fw.x, fw.y);
                float3 fade = float3(1.0 - smoothstep(0.14, 0.32, fwMax), 1.0 - smoothstep(0.30, 0.48, fw.x), 1.0 - smoothstep(1.0, 1.8, fw.x));

                // Relief: the slope of the yarn's height, by differences a pixel or so apart.
                float e = 0.03 + 0.35 * fwMax;
                float2 h0 = KnitHeight(st, rib, fade);
                float hu = KnitHeight(st + float2(e, 0.0), rib, fade).x;
                float hv = KnitHeight(st + float2(0.0, e), rib, fade).x;
                float relief = lerp(_Stitch.z, _Stitch.w, rib);
                float2 slope = float2(hu - h0.x, hv - h0.x) * relief / (e * _Stitch.xy);
                float3 n = normalize(ng - t * slope.x - bt * slope.y);

                // Yarn: the stitch's own colour, a little uneven from stitch to stitch and
                // from skein to skein, darker down between the strands, the plies just showing.
                float2 cell = floor(st);
                float3 albedo = YarnAt(cell, welt);
                albedo = lerp(_TrimColor.rgb, albedo, smoothstep(0.40, 0.42, i.color.a));  // the border along the grass
                float dist = distance(p, _WorldSpaceCameraPos);
                float close = 1.0 - smoothstep(25.0, 90.0, dist);
                albedo *= 1.0 + (FleeceHash3(float3(cell, 7.0)) - 0.5) * 0.10 * fade.x;
                albedo *= lerp(0.90, 1.08, FleeceNoise3(q * 0.045 + 3.0));
                float gap = lerp(0.86, lerp(0.50, 1.0, smoothstep(0.0, 0.50, h0.x)), fade.y * lerp(1.0, fade.z, rib));
                albedo *= gap;
                albedo *= lerp(1.0, 0.82 + 0.26 * h0.y, fade.x * smoothstep(0.2, 0.6, h0.x));
                float fluff = FleeceNoise3(q * 13.0) * 0.5 + FleeceNoise3(q * 31.0) * 0.5;
                albedo *= lerp(1.0, 0.88 + 0.24 * fluff, close);

                float shade = i.color.g * (outside ? 1.0 : 0.6);
                float3 V = normalize(GetWorldSpaceViewDir(p));
                Light L = GetMainLight(TransformWorldToShadowCoord(p));
                L.shadowAttenuation *= CloudShadow(p);
                // Wool is soft: the light wraps a little past the edge of the shadow.
                float ndl = saturate((dot(n, L.direction) + 0.2) / 1.2) * saturate(dot(ng, L.direction) * 6.0 + 1.0);
                float3 sun = L.color * L.shadowAttenuation;
                float3 ambient = SampleSH(n) * shade;
                float3 col = albedo * (sun * ndl + ambient);
                // The halo of loose fibre: it glows along the outline, most of all with the sun behind.
                float edge = 1.0 - saturate(dot(n, V));
                float behind = saturate(dot(-V, L.direction) * 0.5 + 0.5);
                float fuzz = edge * edge * edge * _Rim;
                col += albedo * fuzz * (ambient * 0.6 + sun * shade * (0.10 + 0.85 * behind * behind));
                col = Haze(col, i.positionWS);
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
            #pragma multi_compile_local _ _FALLING
            #pragma vertex vertShadow
            #pragma fragment fragShadow
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Shadows.hlsl"
            float3 _LightDirection;
            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float4 color : COLOR; };
            float4 vertShadow(Attributes v) : SV_POSITION
            {
                float3 pos = v.positionOS.xyz, nrm = v.normalOS, tan = float3(0, 0, 1);
                #ifdef _FALLING
                Drape(pos, nrm, tan, v.color.b);
                #endif
                float3 wp = TransformObjectToWorld(pos);
                float3 wn = TransformObjectToWorldNormal(nrm);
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
