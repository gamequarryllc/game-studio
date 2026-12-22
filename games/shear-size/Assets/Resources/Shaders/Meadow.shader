// The meadow: CC0 grass and mud textures in world space. The grass is shifted by a random
// amount from patch to patch and its detail fades to an average with distance, so the
// tiling never shows; further out tussocks, drifts of tone and wind-combed swathes (MeadowBake)
// take over from the blades; clover, flowers and dry grass drift through it; beyond the farm the
// land is parted into fields by hedges. Mud round the basket, and a baked ground mask (_GroundMask) that darkens and flattens the grass
// where the sheep lies on it and shades the meadow under its bulk.
Shader "ShearSize/Meadow"
{
    Properties
    {
        _GrassDiff ("Grass", 2D) = "white" {}
        _GrassNor ("Grass normal", 2D) = "bump" {}
        _MudDiff ("Mud", 2D) = "white" {}
        _MudNor ("Mud normal", 2D) = "bump" {}
        _GrassTint ("Grass tint", Color) = (1, 1, 1, 1)
        _Fallback ("Colour without textures", Color) = (0.29, 0.33, 0.19, 1)
        _HasTextures ("Has textures", Float) = 0
        _Tile ("Metres per tile", Float) = 2.5
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry+60" }

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        CBUFFER_START(UnityPerMaterial)
            float4 _GrassTint;
            float4 _Fallback;
            float _HasTextures;
            float _Tile;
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
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

            TEXTURE2D(_GrassDiff); SAMPLER(sampler_GrassDiff);
            TEXTURE2D(_GrassNor); SAMPLER(sampler_GrassNor);
            TEXTURE2D(_MudDiff); SAMPLER(sampler_MudDiff);
            TEXTURE2D(_MudNor); SAMPLER(sampler_MudNor);
            TEXTURE2D(_GroundMask); SAMPLER(sampler_GroundMask);
            SAMPLER(sampler_MeadowMap);
            float4 _GroundMaskRect; // x0, z0, 1/width, 1/depth

            float4 _BladeRoot, _BladeTip; // the grass blades' linear colours (WorldBuilder)

            // The factory buildings (Factory.cs): x, z, half width, half depth; height, 0 where not built.
            float4 _YardBox[5];
            float4 _YardTop[5];

            // x: sunlight past the buildings, y: sky light beside them, z: trodden yard.
            float3 Yards(float2 xz, float3 sun)
            {
                float3 r = float3(1, 1, 0);
                for (int k = 0; k < 5; k++)
                {
                    float top = _YardTop[k].x;
                    if (top <= 0.0) continue;
                    float2 c = xz - _YardBox[k].xy, h = _YardBox[k].zw;
                    float2 q = abs(c) - h;
                    float gap = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
                    r.y = min(r.y, lerp(0.25, 1.0, smoothstep(-0.3, min(4.0, top * 0.35), gap)));
                    r.z = max(r.z, 1.0 - smoothstep(0.5, 5.0, gap));
                    // Walk from the ground toward the sun: does it pass through the box?
                    float2 a = (-h - c) / sun.xz, b = (h - c) / sun.xz;
                    float2 lo = min(a, b), hi = max(a, b);
                    float enter = max(max(lo.x, lo.y), 0.0), leave = min(min(hi.x, hi.y), top / sun.y);
                    r.x = min(r.x, 1.0 - smoothstep(0.0, 0.3 + enter * 0.05, leave - enter) * 0.8);
                }
                return r;
            }

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD2;
            };

            #include "FleeceNoise.hlsl"
            #include "Pasture.hlsl"

            float2 Hash2(float2 p)
            {
                float3 q = frac(p.xyx * float3(0.1031, 0.1030, 0.0973));
                q += dot(q, q.yzx + 33.33);
                return frac((q.xx + q.yz) * q.zy);
            }

            // Texture bombing with two looks: a slow noise picks which random shift of the
            // texture each patch uses, and neighbours blend into each other.
            void Shifts(float2 xz, float2 uv, out float2 uvA, out float2 uvB, out float w)
            {
                float k = FleeceNoise3(float3(xz * 0.16, 7)) * 12.0;
                float id = floor(k);
                uvA = uv + Hash2(float2(id, 3.7)); uvB = uv + Hash2(float2(id + 1.0, 3.7));
                w = smoothstep(0.25, 0.75, k - id);
            }

            // Fields about 170 m across: rgb the crop's tint, a the hedge between two fields.
            float4 Fields(float2 xz, float dist)
            {
                xz += (float2(FleeceNoise3(float3(xz * 0.012, 2)), FleeceNoise3(float3(xz * 0.012, 9))) - 0.5) * 60.0;
                float2 q = xz / 170.0, c = floor(q);
                float f1 = 9.0, f2 = 9.0; float2 best = 0;
                for (int y = -1; y <= 1; y++)
                for (int x = -1; x <= 1; x++)
                {
                    float2 g = c + float2(x, y);
                    float d = length(q - g - 0.15 - 0.7 * Hash2(g));
                    if (d < f1) { f2 = f1; f1 = d; best = g; } else if (d < f2) f2 = d;
                }
                float2 h = Hash2(best + 17.0);
                float3 tint = lerp(float3(0.80, 0.90, 0.85), float3(1.30, 1.12, 1.0), h.x);
                tint = lerp(tint, float3(1.75, 1.25, 1.4), step(0.86, h.y));      // hay, cut and drying
                float edge = (f2 - f1) * 85.0;                                     // metres to the border
                float px = max(dist * 0.0016, 0.01);                               // about one pixel
                return float4(tint, (1.0 - smoothstep(3.0, 4.5 + px * 2.0, edge)) * saturate(4.0 / px));
            }

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                return o;
            }

            float3 Unpack(float4 t) { return UnpackNormal(t); }

            half4 frag(Varyings i) : SV_Target
            {
                float3 p = i.positionWS;
                float2 uv1 = p.xz / _Tile;
                float2 uvA, uvB; float w;
                Shifts(p.xz, uv1, uvA, uvB, w);
                float2 dx = ddx(uv1), dy = ddy(uv1);
                float dist = distance(p, _WorldSpaceCameraPos);
                float2 tone = float2(SAMPLE_TEXTURE2D(_MeadowMap, sampler_MeadowMap, DriftA(p.xz)).a, SAMPLE_TEXTURE2D(_MeadowMap, sampler_MeadowMap, DriftB(p.xz)).a);
                float3 drift = MeadowDrift(tone);

                float2 m = (p.xz - _GroundMaskRect.xy) * _GroundMaskRect.zw;
                float4 mask = (all(m > 0) && all(m < 1)) ? SAMPLE_TEXTURE2D(_GroundMask, sampler_GroundMask, m) : float4(1, 0, 0, 1);
                float shade = mask.r;   // 1 open meadow, lower under and beside the sheep
                float trample = mask.g; // flattened, darker grass right at the fleece
                float mudMask = mask.b; // trodden mud round the basket and paths

                Light L = GetMainLight(TransformWorldToShadowCoord(p));
                float3 yard = Yards(p.xz, L.direction);
                mudMask = max(mudMask, yard.z * 0.75);
                // The farm lane: two wheel ruts of pale trodden stone, and worn grass between and beside them.
                float lane = mask.a * 8.0, rag = FleeceNoise3(float3(p.xz * 1.3, 4)) - 0.5;
                float rut = (1.0 - smoothstep(0.32, 0.62, abs(lane - 0.85) + rag * 0.35)) * step(lane, 7.9);
                float worn = 1.0 - smoothstep(1.2, 2.3, lane + rag * 0.9);
                trample = max(trample, worn * 0.8);

                float3 grass, mud, nG, nM;
                if (_HasTextures > 0.5)
                {
                    grass = lerp(SAMPLE_TEXTURE2D_GRAD(_GrassDiff, sampler_GrassDiff, uvA, dx, dy).rgb, SAMPLE_TEXTURE2D_GRAD(_GrassDiff, sampler_GrassDiff, uvB, dx, dy).rgb, w);
                    // Far off, the texture's own light and dark blots would line up in rows: use its average.
                    float flat = smoothstep(15.0, 90.0, dist) * 0.92;
                    grass = lerp(grass, SAMPLE_TEXTURE2D_LOD(_GrassDiff, sampler_GrassDiff, float2(0.5, 0.5), 10).rgb, flat);
                    mud = lerp(SAMPLE_TEXTURE2D(_MudDiff, sampler_MudDiff, uv1 * 1.3).rgb, SAMPLE_TEXTURE2D(_MudDiff, sampler_MudDiff, uv1 * 0.47 + 0.31).rgb, 0.4);
                    nG = normalize(lerp(Unpack(SAMPLE_TEXTURE2D_GRAD(_GrassNor, sampler_GrassNor, uvA, dx, dy)), Unpack(SAMPLE_TEXTURE2D_GRAD(_GrassNor, sampler_GrassNor, uvB, dx, dy)), w));
                    nG = normalize(lerp(nG, float3(0, 0, 1), flat));
                    nM = Unpack(SAMPLE_TEXTURE2D(_MudNor, sampler_MudNor, uv1 * 1.3));
                }
                else
                {
                    grass = _Fallback.rgb; mud = float3(0.2, 0.16, 0.11); nG = float3(0, 0, 1); nM = nG;
                }
                // The CC0 texture is a dry upland; recolour it to the grass cards' summer green
                // so the 40 m edge of the instanced grass disappears.
                float lum = dot(grass, float3(0.3, 0.59, 0.11));
                grass = lerp(grass, lum * float3(0.26, 0.50, 0.09), 0.9); // about sRGB (70, 96, 40) under the grass
                grass *= _GrassTint.rgb;
                float4 grows = PastureMix(p.xz) * (1.0 - 0.75 * smoothstep(120.0, 400.0, dist)); // far off, fields take over
                grass = PastureTint(grass, grows) * drift;
                // Under the standing grass the ground is the green of the blades' feet, never soil.
                // As the tufts thin out and shrink it takes on the colour of the meadow as a whole.
                float2 flatTo = p.xz - _WorldSpaceCameraPos.xz;
                float open = smoothstep(5.0, 26.0, length(flatTo));
                float3 foot = PastureTint(GrassGround(_BladeRoot.rgb, _BladeTip.rgb), grows) * lerp(0.75, 1.25, saturate(lum * 4.0)) * lerp(0.8, 1.2, tone.x);
                grass = lerp(foot, grass, open * 0.95 + 0.05);
                // Tussocks: lit on the sunny side and dark between. Their mips level them out with distance.
                float4 clump = SAMPLE_TEXTURE2D(_MeadowMap, sampler_MeadowMap, p.xz / 23.0);
                float2 slope = (clump.rg - 0.5) * 2.0 * (1.0 - trample);
                float rough = open * lerp(0.15, 1.0, smoothstep(0.30, 0.72, tone.x)) * (1.0 - smoothstep(60.0, 160.0, dist)); // tussocky here, smooth sward there
                slope *= rough;
                grass *= lerp(1.0, 0.76 + 0.60 * clump.b, rough);
                // The wind combs the grass into long swathes, and gusts run over them.
                float2 blown = float2(dot(p.xz, MEADOW_WIND), dot(p.xz, float2(-MEADOW_WIND.y, MEADOW_WIND.x)));
                float comb = SAMPLE_TEXTURE2D(_MeadowMap, sampler_MeadowMap, blown / float2(150.0, 61.0) - float2(_Time.y * 0.016, 0)).a - 0.5;
                comb *= 1.0 - 0.8 * smoothstep(70.0, 260.0, dist);
                grass *= 1.0 + comb * 0.40 * open;
                // From here the flowers are only a haze of colour over the grass.
                float haze = smoothstep(20.0, 45.0, dist) * shade;
                grass = lerp(grass, float3(0.42, 0.36, 0.03), grows.y * 0.05 * haze);
                grass = lerp(grass, float3(0.40, 0.42, 0.34), grows.z * 0.03 * haze);
                // Fields and hedges beyond the farm.
                float away = smoothstep(230.0, 330.0, length(p.xz - float2(40.0, 0.0)));
                if (away > 0.0)
                {
                    float4 field = Fields(p.xz, dist);
                    grass *= lerp(float3(1, 1, 1), field.rgb, away);
                    grass = lerp(grass, float3(0.020, 0.042, 0.012), field.a * away * 0.85);
                }
                float steep = smoothstep(0.985, 0.90, normalize(i.normalWS).y);
                grass *= lerp(float3(1, 1, 1), float3(1.35, 1.12, 0.95), steep * saturate(0.35 + tone.x)); // thinner, drier turf on the slopes
                grass = lerp(grass, grass * float3(0.78, 0.8, 0.62), trample * 0.7);
                float mudN = saturate(mudMask + (FleeceNoise3(float3(p.xz * 0.9, 1)) - 0.5) * 0.8 * mudMask);
                float3 albedo = lerp(grass, mud, smoothstep(0.3, 0.7, mudN));
                albedo = lerp(albedo, mud * float3(1.75, 1.62, 1.40) + 0.035, rut * 0.9);
                mudN = max(mudN, rut);
                float3 nT = normalize(lerp(nG, nM, mudN));
                float3 n = normalize(float3(nT.x, nT.z, nT.y)); // tangent space on a flat ground: x, y(up), z
                n = normalize(normalize(i.normalWS) + float3(n.x - slope.x * 0.6, 0, n.z - slope.y * 0.6)); // the distant hills slope

                L.shadowAttenuation = min(L.shadowAttenuation, yard.x) * CloudShadow(p);
                float ndl = saturate(dot(n, L.direction));
                float3 ambient = SampleSH(float3(0, 1, 0));
                float3 col = albedo * (L.color * L.shadowAttenuation * ndl * lerp(0.35, 1.0, shade) + ambient * lerp(0.45, 1.0, shade) * yard.y) * lerp(0.6, 1.0, yard.y);
                // Blades lying over catch the light at a low angle, most toward the sun where it shines through them.
                float3 V = (_WorldSpaceCameraPos - p) / dist;
                float low = 1.0 - saturate(V.y); low *= low; low *= low;
                float toSun = saturate(dot(-V, L.direction) * 0.5 + 0.5);
                col += grass * L.color * L.shadowAttenuation * shade * low * open * (0.10 + 0.55 * toSun * toSun) * saturate(0.6 + comb * 2.2) * (1.0 - mudN);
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
