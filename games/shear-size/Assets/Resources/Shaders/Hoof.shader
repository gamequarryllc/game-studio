// The giant cloven hoof (tools/blender/hoof.py): matte, chalky grey keratin with fine streaks
// down the wall and shallow growth rings, a little dried mud and grass stain at the base, and short dark hair
// lying flat on the pastern and lapping over the top of the horn: a skin with hairs drawn on it, and over it
// cards of a dozen hairs each whose edges and tips are cut out here. No textures.
// What the vertex colours hold is listed at the top of hoof.py. Towards the wool of the leg more and more of the
// hairs are wool, and locks of it (made by World/HoofWool.cs) hang over them until it is shorn.
Shader "ShearSize/Hoof"
{
    Properties
    {
        _HornColor ("Horn", Color) = (0.235, 0.228, 0.225, 1)
        _StreakColor ("Pale clouding", Color) = (0.40, 0.375, 0.335, 1)
        _MudColor ("Dried mud", Color) = (0.313, 0.265, 0.206, 1)
        _Smoothness ("Smoothness", Float) = 0.60
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry" }
        AlphaToMask On // the hairs' edges, softened by the 4x MSAA

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        CBUFFER_START(UnityPerMaterial)
            float4 _HornColor;
            float4 _StreakColor;
            float4 _MudColor;
            float _Smoothness;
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

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float4 color : COLOR; float4 uv : TEXCOORD0; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                float4 color : TEXCOORD2;   // R height up the horn, G cleft, B metres to the wool, A 1 where that is shorn (locks: R length, G width in metres, A broad patches)
                float4 hair : TEXCOORD3;    // x hairs across (on horn: metres round the wall), y root 0 to tip 1 (on skin: hair lengths up it), z 0 horn, 1 skin, 2 card, 3 card over the horn, 4 lock of wool, w a card's random number
            };

            #include "FleeceNoise.hlsl"
            #include "Fleece.hlsl"
            #include "FleeceBody.hlsl"

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                float kind = floor(v.color.b * 255.0 + 0.5);
                float2 shorn = ShornAt(float3(v.uv.z, 0, v.uv.w));
                [branch] if (kind > 119.0 && kind < 140.0)
                {
                    // A lock of wool: it shrinks into its root as the wool there is cut.
                    float code = kind - 120.0, edge = fmod(code, 2.0);
                    o.positionWS = lerp(o.positionWS, float3(v.uv.z, v.uv.x - 0.05, v.uv.w), smoothstep(0.03, 0.30, shorn.y));
                    if (shorn.y > 0.29) o.positionWS.y = -20.0;
                    o.positionCS = TransformWorldToHClip(o.positionWS);
                    o.color = float4(v.color.r * 2.0, v.color.g * 0.5, 0.0, FleeceNoise3(o.positionWS * 0.45 + 3.0) * 0.4 + FleeceNoise3(o.positionWS * 0.13 + 9.0) * 0.6);
                    o.hair = float4(edge * 2.0 - 1.0, (code - edge) / 8.0, 4.0, v.color.a);
                    return o;
                }
                o.color = float4(v.color.rg, lerp(v.uv.y, v.uv.x, shorn.x), shorn.x);
                float rim = kind > 109.0, code = kind - 100.0 - 10.0 * rim, edge = fmod(code, 2.0);
                o.hair = kind < 1.0 ? float4(v.color.a * 10.0, 0.0, 0.0, 0.0)     // metres round the wall
                    : kind > 254.0 ? float4(v.color.r * 10.0 / 0.014, v.color.a * 9.0 / 0.60, 1.0, 0.0)     // ROUND and UP in hoof.py
                    : float4(edge * floor(lerp(9.0, 14.0, v.color.r) * (1.0 - 0.35 * rim)), (code - edge) / 6.0, 2.0 + rim, v.color.a);
                return o;
            }

            // A lock of wool hanging over the hair: a few strands, each ending where it likes, in the fleece's own colours.
            half4 Lock(Varyings i, float3 p, float3 n, float foot)
            {
                float x = i.hair.x, t = i.hair.y, seed = i.hair.w * 40.0;
                float2 at = float2(x * i.color.g * 0.5 + seed, t * i.color.r * 0.7 + seed * 1.7) / FLEECE_TILE;
                float4 fibre = SAMPLE_TEXTURE2D_LOD(_FleeceLocks, sampler_FleeceLocks, at, log2(max(foot * i.color.g * 0.5 / FLEECE_TILE * 512.0, 1.0)));
                float wave = x + 0.28 * sin(t * 7.0 * i.color.r + seed) * t, strand = (wave * 0.5 + 0.5) * 4.0 + (fibre.b - 0.5) * 0.8;
                float s = floor(strand), f = abs(frac(strand) - 0.5);
                float tip = lerp(0.50, 1.0, FleeceHash33(float3(s, seed, 3.0)).x);
                float inside = min((tip - t) * 2.2 + 0.1 - f * smoothstep(0.15, 0.8, t / tip) * 1.1, (1.0 - abs(wave)) * 1.4 + (fibre.b - 0.55) * 0.5);
                inside = min(inside, t * 5.0 + (fibre.b - 0.62) * 1.6); // it comes out from between the locks round it
                float cover = saturate(inside / max(foot * 1.4, 0.03));
                clip(cover - 0.06);
                float dist = distance(p, _WorldSpaceCameraPos), near = 1.0 - smoothstep(12.0, 40.0, dist);
                float3 across = normalize(cross(n, float3(0.80, -0.60, -0.084)));
                n = normalize(n + (across * (fibre.r - 0.5) + float3(0, 1, 0) * (fibre.g - 0.5)) * 2.2 * near);
                float3 V = normalize(GetWorldSpaceViewDir(p));
                Light L = GetMainLight(TransformWorldToShadowCoord(p + n * 0.10 * t)); // clear of the fleece it hangs from
                float thread = lerp(0.5, FleeceHash33(float3(floor((wave + 0.03 * sin(t * i.color.r * 60.0 + seed)) * i.color.g * 45.0), seed, 8.0)).y, saturate(1.3 - foot * i.color.g * 45.0));
                float open = lerp(1.0, lerp(0.50, 1.25, smoothstep(0.12, 0.8, fibre.b)) * (1.0 - 0.5 * f) * lerp(0.72, 1.2, thread), near) * lerp(1.0, 0.86, t) * FleeceShade(p);
                float3 albedo = FleeceColor(i.color.aaaa, (fibre.a - 0.5) * 0.3 + (i.hair.w - 0.5) * 0.12);
                float3 col = FleeceLit(albedo, n, V, L.direction, L.color * L.shadowAttenuation * CloudShadow(p), SampleSH(n) * float3(1.04, 1.0, 0.92), open);
                return half4(FleeceGlow(Haze(col, p), p, 1.0, n, V), cover);
            }

            half4 frag(Varyings i) : SV_Target
            {
                float3 p = i.positionWS;
                float3 n = normalize(i.normalWS);
                float foot = fwidth(i.hair.x); // on horn: metres of wall a pixel covers, across the fibres
                [branch] if (i.hair.z > 3.5) return Lock(i, p, n, foot);
                float h = p.y, hair = saturate(i.hair.z), dist = distance(p, _WorldSpaceCameraPos);
                float2 d2 = p.xz - float2(112.4, 45.0);
                // Along and across the hoof, sheared so that lines on it lean with the front wall.
                float2 l = float2(d2.x * 0.99452 + d2.y * 0.10453, -d2.x * 0.10453 + d2.y * 0.99452);
                float3 s = float3(l.x + 0.55 * h * smoothstep(1.0, 4.5, l.x), l.y, i.color.r);
                float close = 1.0 - smoothstep(10.0, 34.0, dist);

                // Horn and hair share only a narrow seam, so each is worked out just where it shows.
                float sun = 1.0; // share of the sun let in
                float3 albedo = 0, along = 0; float smooth = _Smoothness, cover = 1.0, sheen = 0.0;
                [branch] if (hair < 1.0)
                {
                    // Matte grey keratin: broad soft clouding and fine streaks down the wall.
                    float band = FleeceNoise3(float3(s.x * 0.8, s.z * 1.3, s.y * 0.8));
                    float lines = 0.5, fine = 0.5, crack = 0.0, chip = 0.0, w = i.hair.x;
                    [branch] if (close > 0.0)
                    {
                        // Fibres straight down the wall, each set only while a pixel can hold it.
                        lines = lerp(0.5, FleeceNoise3(float3(w * 14.0, s.z * 2.6, 2.0)), close);
                        float fibre = FleeceNoise3(float3(w * 48.0, s.z * 6.0, 5.0)) - 0.5;
                        float thread = FleeceNoise3(float3(w * 125.0, s.z * 15.0, 9.0)) - 0.5;
                        fine = 0.5 + close * (fibre * (1.0 - smoothstep(0.014, 0.032, foot)) + 0.8 * thread * (1.0 - smoothstep(0.006, 0.014, foot)));
                        // A few hairline cracks: they wander with the fibres and come and go.
                        float c = FleeceNoise3(float3(w * 2.3 + (lines - 0.5) * 0.25, s.z * 1.1, 31.0));
                        crack = (1.0 - smoothstep(0.4, 1.0, abs(c - 0.5) / (0.007 + foot * 2.0)))
                              * smoothstep(0.50, 0.62, FleeceNoise3(float3(w * 1.7, s.z * 2.6, 44.0))) * saturate(1.0 - 3.0 * i.color.g) * close;
                        // Flakes broken out of the worn edge.
                        chip = smoothstep(0.62, 0.68, FleeceNoise3(float3(w * 6.0, s.z * 13.0, 17.0)) + 0.10 - s.z * 0.55) * (1.0 - smoothstep(0.22, 0.34, s.z)) * close;
                    }
                    albedo = lerp(_HornColor.rgb, _StreakColor.rgb, smoothstep(0.25, 0.85, band) * 0.6);
                    fine = 0.5 + (fine - 0.5) * lerp(0.25, 0.95, smoothstep(0.3, 0.7, FleeceNoise3(float3(s.x * 1.3, s.z * 1.7, s.y * 1.3) + 13.0))); // the wall is rubbed smooth in places
                    albedo *= lerp(0.84, 1.16, lines) * lerp(0.52, 1.48, fine);
                    // Shallow growth rings, parallel to the coronet, and a dark rim right under the hair.
                    float ringAt = s.z * 38.0 + 1.6 * FleeceNoise3(p * 0.8);
                    float ring = 0.5 + 0.5 * sin(ringAt);
                    albedo *= lerp(0.93, 1.04, ring);
                    albedo = lerp(albedo, float3(0.011, 0.010, 0.010), smoothstep(0.86, 1.0, s.z + (lines - 0.5) * 0.10) * 0.8); // stained dark where the hair begins
                    // The worn lower edge is paler, with a ragged, chipped line.
                    float worn = 1.0 - smoothstep(0.05, 0.26, s.z + (fine - 0.5) * 0.16 + (band - 0.5) * 0.14);
                    albedo = lerp(albedo, _StreakColor.rgb * lerp(0.9, 1.7, fine), worn * 0.65);
                    smooth *= lerp(0.92, 1.05, lines);
                    albedo = lerp(albedo, _StreakColor.rgb * lerp(0.7, 1.2, fine), chip * 0.6);
                    albedo *= 1.0 - 0.65 * crack;

                    // Dried mud caked at the base: a ragged, crumbly edge with runs and splashes above it.
                    float mud = 0.0;
                    [branch] if (h < 1.4) // neither mud nor grass stain reaches higher
                    {
                        float crumb = FleeceNoise3(p * 13.0 + 3.0) * 0.6 + FleeceNoise3(p * 31.0 + 8.0) * 0.4;
                        float clump = FleeceNoise3(p * 2.3 + 21.0), runs = FleeceNoise3(float3(s.x * 5.0, h * 0.7, s.y * 5.0) + 12.0);
                        float caked = 0.10 + clump * 0.55 + (runs - 0.4) * 0.5 + (crumb - 0.5) * 0.5 - h;
                        mud = smoothstep(lerp(-0.16, -0.03, close), lerp(0.20, 0.08, close), caked); // a cut edge near by, soft far off
                        float splash = smoothstep(lerp(0.70, 0.74, close), lerp(0.88, 0.84, close), FleeceNoise3(p * 9.0 + 40.0) + (crumb - 0.5) * 0.15) * (1.0 - smoothstep(0.7, 1.4, h));
                        mud = max(mud, splash * 0.55);
                        float3 mudCol = _MudColor.rgb * lerp(0.45, 1.35, crumb) * lerp(0.7, 1.15, clump) * lerp(0.6, 1.0, saturate(h / 0.7));
                        float grass = smoothstep(0.52, 0.80, FleeceNoise3(float3(s.x * 2.6, h * 1.1, s.y * 2.6) + 17.0)) * (1.0 - smoothstep(0.2, 0.9, h));
                        albedo = lerp(albedo, mudCol, mud * 0.92);
                        albedo = lerp(albedo, float3(0.040, 0.050, 0.018), grass * 0.35);
                        smooth *= 1.0 - 0.80 * max(mud, grass * 0.6);
                        [branch] if (close > 0.0)
                        {
                            // It stands out from the wall: a paler, dried lip, and lumps lit from the sky,
                            // by how the crumbs change a finger's width higher up.
                            float higher = FleeceNoise3((p + float3(-0.012, 0.022, 0.006)) * 13.0 + 3.0) * 0.6 + FleeceNoise3((p + float3(-0.012, 0.022, 0.006)) * 31.0 + 8.0) * 0.4;
                            float lump = clamp((crumb - higher) * 2.4, -0.45, 0.6);
                            albedo *= 1.0 + close * mud * (lump + 0.18 * (1.0 - smoothstep(0.06, 0.22, caked)));
                        }
                    }

                    // The rings catch the light a little, some more than others.
                    n = normalize(n - float3(0, 1, 0) * (cos(ringAt) * (0.02 + 0.10 * band) + cos(ringAt * 2.7 + band * 5.0) * 0.05 * lines) * close * (1.0 - mud));
                    // Each fibre leans its own way, so the light breaks up along the wall.
                    n = normalize(n + normalize(cross(float3(0, 1, 0), n) + 1e-4) * ((fine - 0.5) * 0.22 + (lines - 0.5) * 0.10) * (1.0 - mud * 0.8));
                }

                [branch] if (hair > 0.0)
                {
                    // One hair per column: random length, tone and place, dark at the root, sun-browned at the tip.
                    bool card = i.hair.z > 1.5;
                    float seed = floor(i.hair.w * 255.0 + 0.5) * 17.0;
                    float column = floor(i.hair.x), f = i.hair.x - column - 0.5;
                    float px = foot, fine = 1.0 - smoothstep(0.75, 1.8, px); // hairs thinner than a pixel melt together
                    float3 r; float t = i.hair.y;
                    if (!card)
                    {
                        float up = i.hair.y + frac(column * 0.618034) * 7.0;
                        r = FleeceHash33(float3(column, floor(up), 9.0));
                        t = 1.0 - frac(up);
                    }
                    else
                    {
                        r = FleeceHash33(float3(column, seed, 3.0));
                        // Each hair ends at its own length, tapering to a point.
                        bool rim = i.hair.z > 2.5;
                        float tip = lerp(rim ? 0.5 : 0.62, 1.0, r.x);
                        float width = 0.54 * sqrt(saturate((tip - t) / 0.42)) * saturate(0.35 + t * 6.0);
                        cover = lerp(width * 1.7, saturate((width - abs(f)) / max(px, 1e-3) + 0.5), fine);
                        cover = saturate(cover * 1.35 - 0.2); // no veil of stray dots past the tips
                        clip(cover - 0.06);
                        t = saturate(t / tip);
                    }
                    // Up at the wool more and more of the hairs are wool, patch by patch and card by card.
                    float wool = 0.0;
                    [branch] if (i.color.b < 2.6)
                    {
                        float to = i.color.b + (FleeceNoise3(p * 1.4 + 7.0) - 0.5) * 1.1 * saturate(i.color.b * 2.0 + 0.3) + (card ? i.hair.w - 0.5 : 0.0) * 0.4;
                        wool = (1.0 - smoothstep(0.0, 1.9, to)) * lerp(0.55, 0.42, i.color.a);
                    }
                    float woolly = lerp(wool, step(r.y, wool), fine);
                    float pale = smoothstep(0.55, 1.0, t) * lerp(0.35, 1.0, r.y) * (card ? (i.hair.z > 2.5 ? 0.4 : 1.0) : 0.3); // the skin is the shade between the cards
                    float3 hairCol = lerp(float3(0.0070, 0.0058, 0.0052), float3(0.0185, 0.0145, 0.0118), r.z * r.z);
                    hairCol = lerp(hairCol, float3(0.070, 0.053, 0.039), pale * 0.75);
                    hairCol = lerp(hairCol, lerp(float3(0.205, 0.170, 0.128), float3(0.34, 0.285, 0.215), r.z * wool * 1.6), woolly * lerp(0.35, 0.95, r.z));
                    hairCol *= lerp(lerp(0.45, 0.6, wool), 1.0, smoothstep(0.0, 0.55, t)) * (1.0 - 1.1 * abs(f) * fine);  // roots lie in shade
                    albedo = hairCol;
                    // Only the tips take the full sun, and none reaches into the cleft (the shadow map leaks there).
                    sun = lerp(0.42, 1.0, max(pale, wool)) * (1.0 - smoothstep(0.15, 0.42, i.color.g));
                    smooth *= 0.25;
                    // The way the hair lies: down the leg, along the skin. Each hair is round.
                    along = float3(0.80, -0.60, -0.084); along = normalize(along - n * dot(along, n));
                    n = normalize(n + cross(along, n) * f * 1.1 * fine + along * (r.x - 0.5) * 0.35);
                    sheen = lerp(0.5, r.z, fine);
                }
                // The band of horn under the hanging locks is shaded.
                float under = (1.0 - hair) * smoothstep(0.86, 1.0, s.z);
                float occlusion = (1.0 - 0.82 * i.color.g) * (1.0 - 0.55 * under) * lerp(0.55, 1.0, saturate(h / 0.6));

                float3 V = normalize(GetWorldSpaceViewDir(p));
                Light L = GetMainLight(TransformWorldToShadowCoord(p));
                L.shadowAttenuation *= CloudShadow(p) * sun;
                float ndl = saturate(dot(n, L.direction));
                float3 H = normalize(L.direction + V);
                float rough = max(0.08, (1.0 - smooth) * (1.0 - smooth));
                float a2 = rough * rough;
                float d = dot(n, H) * dot(n, H) * (a2 - 1.0) + 1.0;
                float ggx = a2 / (3.14159 * d * d + 1e-4);
                float fres = 0.04 + 0.96 * pow(1.0 - saturate(dot(n, V)), 5.0);
                float3 spec = ggx * 0.04 * L.color * ndl * L.shadowAttenuation * 0.16 * (1.0 - hair);
                float3 env = 0;
                [branch] if (hair < 1.0)
                {
                    float3 envRaw = GlossyEnvironmentReflection(reflect(-V, n), 1.0 - smooth, occlusion);
                    env = dot(envRaw, float3(0.3, 0.59, 0.11)) * float3(0.9, 0.86, 0.8) * fres * 0.20 * (1.0 - hair); // neutral, no blue sheen
                }
                float3 ambient = SampleSH(n);
                [branch] if (hair > 0.0)
                {
                    // Light runs along hair in bands, across it (Kajiya and Kay): the sun's, and the sky's far softer one.
                    float th = dot(along, H), tv = dot(along, V);
                    float band = pow(saturate(1.0 - th * th), 18.0);
                    spec = (L.color * L.shadowAttenuation * saturate(ndl * 1.5 + 0.1) * band * 0.032 + ambient * 0.028 * (1.0 - tv * tv)) * sheen * occlusion;
                }
                float3 col = albedo * (L.color * L.shadowAttenuation * ndl + ambient) * occlusion + spec + env;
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
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vertShadow
            #pragma fragment fragShadow
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Shadows.hlsl"
            float3 _LightDirection;
            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float4 color : COLOR; };
            float4 vertShadow(Attributes v) : SV_POSITION
            {
                if (v.color.b > 0.38 && v.color.b < 0.55) return float4(0, 0, 0, 1); // hair cards and locks: the skin under them casts their shadow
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
