// The giant sweater of the ending (tools/blender/sweater.py, Play/Ending.cs): stockinette
// in oatmeal yarn, 2 x 2 ribbing at the hem, cuff and neck, a Fair Isle band round the yoke.
// No textures: every stitch is drawn from the mesh's UVs (metres: u across the stitches, v up
// them). A stitch is 1.5 m wide, so the Vs read from 150 m; as they shrink under a few pixels
// they melt into the wales (the "ribbed" look of knit from far away), then into plain cloth.
// Vertex colour: R ribbing, G shade, B the rolled welts.
Shader "ShearSize/Sweater"
{
    Properties
    {
        _YarnColor ("Yarn", Color) = (0.60, 0.585, 0.53, 1)
        _TrimColor ("Welts and band, first colour", Color) = (0.36, 0.065, 0.045, 1)
        _InkColor ("Band, second colour", Color) = (0.055, 0.085, 0.15, 1)
        _Stitch ("Stitch width and height, relief of plain knit and of ribbing (m)", Vector) = (1.5, 1.2, 0.28, 0.45)
        _Bands ("First row of the yoke band and of the hem band", Vector) = (110, 10, 0, 0)
        _Rim ("Fuzz lit from behind", Float) = 1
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
        CBUFFER_END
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
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.tangentWS = TransformObjectToWorldDir(v.tangentOS.xyz);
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
