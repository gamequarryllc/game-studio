// The sleeping sheep's head (tools/blender/head.py). Vertex colour masks:
// R black face (short dark hair), G wool (forehead and back of the head),
// B cavity (eye slits, nostrils, mouth, between the locks), A ear (glows pink when the sun is behind it).
// The hair is one tiling texture (tools/blender/facehair.py) laid along the way a sheep's hair lies.
Shader "ShearSize/Face"
{
    Properties
    {
        _EarGlow ("Ear glow", Color) = (0.55, 0.25, 0.21, 1)
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry+50" }

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        CBUFFER_START(UnityPerMaterial)
            float4 _EarGlow;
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

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float4 color : COLOR; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                float4 color : TEXCOORD2;
                float4 slow : TEXCOORD3;
                float3 bend : TEXCOORD4; // xy: how far the hair wanders, z: broad patches of brown
            };

            #include "FleeceNoise.hlsl"
            #include "Fleece.hlsl"

            TEXTURE2D(_FaceHair); SAMPLER(sampler_FaceHair); // RG slope, B height, A tone

            #include "Doze.hlsl"

            // The coat as a flat sheet: x metres toward the nose, y metres round the skull from its
            // ridge. Hair lies along lines of equal y: back from the nose, a little down the cheek, and
            // parting round the eye to climb over the brow. `vx`, `vy`: how y changes along the head
            // and round it, so the hair knows which way it points.
            float2 Coat(float3 m, float2 bend, out float vx, out float vy)
            {
                float t = saturate((m.x - 18.0) / 20.0), a = atan2(m.y, m.z - 2.5), round = a * (14.0 - 6.0 * t * t * (3.0 - 2.0 * t));
                float2 e = float2(m.x - 15.0, round - 11.6);
                float part = 0.62 * exp(-dot(e, e) / 30.0), slant = 0.20 * smoothstep(0.3, 1.3, a);
                vx = slant - part * e.y * e.x / 15.0 - a * 1.8 * t * (1.0 - t);
                vy = 1.0 - part * (1.0 - e.y * e.y / 15.0);
                return float2(m.x + bend.y, round + slant * (m.x - 15.0) - part * e.y + bend.x);
            }

            // The wisps, and in the second one the single hairs or, far off, the broad wisps.
            void Hair(float2 coat, float2 dx, float2 dy, float fine, float far, out float4 h1, out float4 h2)
            {
                h1 = 0.5;
                h2 = SAMPLE_TEXTURE2D_GRAD(_FaceHair, sampler_FaceHair, coat / 8.5, dx / 8.5, dy / 8.5);
                [branch] if (fine > 0.0) h1 = lerp(0.5, SAMPLE_TEXTURE2D_GRAD(_FaceHair, sampler_FaceHair, coat / float2(3.4, 2.7) + 0.37, dx / float2(3.4, 2.7), dy / float2(3.4, 2.7)), fine);
                [branch] if (far > 0.0) h1 = lerp(h1, SAMPLE_TEXTURE2D_GRAD(_FaceHair, sampler_FaceHair, coat / float2(26.0, 21.0) + 0.61, dx / 23.0, dy / 23.0), far);
            }

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                float3 still = o.positionWS; // the coat's wander belongs to the skin, so it moves along
                DozeMove(o.positionWS, o.normalWS, v.color.a);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.color = v.color;
                o.slow = FleeceSlow(still);
                float3 q = still;
                o.bend = float3((float2(FleeceNoise3(q * 0.21), FleeceNoise3(q * 0.22 + 20.0)) - 0.5) * float2(0.9, 2.0), FleeceNoise3(q * 0.31 + 6.0));
                return o;
            }

            // The horn, ear and leg that shade the face are 10-30 m off, so their shadows have wide
            // soft edges: six looks at the shadow map round a disc facing the sun, the disc turned
            // a little by every strand of hair so the looks melt together.
            float SoftShadow(float3 p, float3 sun, float strand)
            {
                float3 u = normalize(cross(sun, float3(0, 1, 0))), v = cross(sun, u);
                float sum = 0.0;
                for (int k = 0; k < 6; k++)
                {
                    float a = (k + strand * 1.5) * 2.39996, r = 1.7 * sqrt((k + 0.5) / 6.0);
                    sum += MainLightRealtimeShadow(TransformWorldToShadowCoord(p + sun * 0.4 + (u * cos(a) + v * sin(a)) * r));
                }
                return sum / 6.0;
            }

            half4 frag(Varyings i) : SV_Target
            {
                float3 p = i.positionWS;
                float3 n0 = normalize(i.normalWS);
                float dist = distance(p, _WorldSpaceCameraPos);
                float black = i.color.r, wool = i.color.g, cav = i.color.b, ear = i.color.a;

                float3 l = ToHead(p), m = float3(l.x, abs(l.y), l.z);
                float face = black * (1.0 - ear);
                // The eye's frame: along the closed lid, up across it, and outward.
                float3 e = m - float3(15.4, 11.3, 13.0);
                float3 eye = float3(dot(e, float3(0.98713, -0.15381, -0.04372)), dot(e, float3(0.0, -0.27342, 0.96187)), dot(e, float3(0.1599, 0.9495, 0.2699)));

                // Which part of the face this is.
                float3 np = (m - float3(39.0, 0.0, 6.3)) / float3(3.0, 3.3, 2.3);
                float nose = 0.0, atNose = length(np); // bare, wet skin
                [branch] if (atNose < 1.2) nose = face * (1.0 - smoothstep(0.70, 0.98, atNose + (FleeceNoise3(p * 1.3) - 0.5) * 0.22));
                float muzzle = smoothstep(25.0, 34.0, l.x);
                float brow = exp(-(eye.x * eye.x / 14.0 + (eye.y - 3.2) * (eye.y - 3.2) / 3.0)) * smoothstep(-5.0, -2.0, eye.z);
                float cheek = exp(-dot((m - float3(20.0, 8.6, 8.0)) / float3(6.0, 5.0, 3.0), (m - float3(20.0, 8.6, 8.0)) / float3(6.0, 5.0, 3.0)));
                float lid = face * (1.0 - smoothstep(0.75, 1.1, length(float2(eye.x / 2.8, (eye.y - 0.1) / 1.7)))) * smoothstep(-3.5, -2.0, eye.z);

                // Short dense hair in wisps about 30 cm across, and close up the single hairs in them.
                float fineHair = 1.0 - smoothstep(16.0, 48.0, dist), coarseHair = 1.0 - 0.6 * smoothstep(60.0, 200.0, dist);
                float vx = 0.0, vy = 1.0; float2 coat; float3 along, across; // along: toward the roots
                if (ear > 0.5) { coat = float2(l.z, l.x) * 1.5 + i.bend.xy * 0.4; along = HEAD_UP; across = HEAD_U; }
                else
                {
                    coat = Coat(m, i.bend.xy, vx, vy);
                    along = HEAD_U; across = cross(n0, HEAD_U) * (l.y < 0.0 ? 1.0 : -1.0);
                }
                float2 cdx = ddx(coat), cdy = ddy(coat);
                float wisps = smoothstep(22.0, 46.0, dist) * (1.0 - 0.7 * smoothstep(120.0, 260.0, dist));
                // Under the cheekbone the skin runs straight in toward the middle of the skull, and
                // the sheet would smear there: measure outward from the middle instead.
                float2 spoke = float2(m.y, m.z - 2.5); float out1 = length(spoke); spoke /= max(out1, 0.1);
                float2 facing = abs(float2(dot(n0, HEAD_L * (l.y < 0.0 ? -1.0 : 1.0)) * spoke.x + dot(n0, HEAD_UP) * spoke.y, dot(n0, HEAD_L * (l.y < 0.0 ? -1.0 : 1.0)) * spoke.y - dot(n0, HEAD_UP) * spoke.x));
                float ledge = smoothstep(0.42, 0.66, facing.y / (facing.x + facing.y + 1e-3)) * (1.0 - step(0.5, ear));
                float2 flat = float2(coat.x, out1 * 1.2 + i.bend.x), fdx = ddx(flat), fdy = ddy(flat);
                float4 h1 = 0.5, h2 = 0.5;
                [branch] if (black > 0.0)
                {
                    Hair(coat, cdx, cdy, fineHair, wisps, h1, h2);
                    [branch] if (ledge > 0.0)
                    {
                        float4 k1, k2; Hair(flat, fdx, fdy, fineHair, wisps, k1, k2);
                        h1 = lerp(h1, k1, ledge); h2 = lerp(h2, k2, ledge);
                    }
                }
                float strand = saturate(0.5 + (h2.a - 0.5) * 0.75 * coarseHair + (h1.a - 0.5) * lerp(0.45, 0.85, wisps));
                float deep = (h2.b - 0.60) * coarseHair + (h1.b - 0.60) * 0.6; // below 0: down between the hairs

                // Under full wool (most of the back of the head) none of the skin shows, so it is not worked out.
                float w = saturate(wool * 1.2);
                float3 albedo = 0, n = n0; float white = 0.0;
                [branch] if (w < 1.0)
                {
                    // Near black, warming to brown round the muzzle, on the brow and along the cheekbone.
                    float warm = saturate(muzzle * 0.65 + brow * 0.75 + cheek * 0.5 + ear * 0.35) * lerp(0.35, 1.25, i.bend.z);
                    float3 hair = lerp(float3(0.0042, 0.0042, 0.0046), float3(0.0067, 0.0060, 0.0058), saturate(warm));
                    float furry = (1.0 - nose) * (1.0 - 0.85 * lid);
                    hair *= lerp(1.0, lerp(0.45, 1.7, strand * strand) * saturate(1.0 + 1.3 * deep), furry);
                    // A Swaledale's markings: a white muzzle, and white above and below the eye. White hairs
                    // stray out into the black, so the edge is ragged along the lie of the coat.
                    float stray = (strand - 0.5) * 1.1 + (i.bend.z - 0.5) * 0.9;
                    float2 above = (eye.xy - float2(0.9, 2.5)) / float2(4.3, 2.5), below = (eye.xy - float2(1.3, -2.7)) / float2(3.3, 1.5);
                    float ring = 1.0 - smoothstep(0.55, 1.10, min(length(above), length(below)) - stray * 0.42);
                    ring *= smoothstep(-4.5, -2.5, eye.z);
                    white = face * max(smoothstep(25.5, 31.5, l.x + stray * 5.0), ring) * (1.0 - nose) * (1.0 - lid);
                    hair = lerp(hair, float3(0.300, 0.283, 0.258) * lerp(0.50, 1.12, strand) * saturate(1.0 + 0.9 * deep), white);
                    // Bare skin: the eyelids, finely creased along the lid, and the nose, pebbled and wet.
                    [branch] if (lid > 0.0)
                    {
                        float fold = sin((eye.y - 0.24 * eye.x * eye.x * 0.4) * 11.0 + FleeceNoise3(p * 1.7) * 4.0) * 0.5 + 0.5;
                        hair = lerp(hair, float3(0.150, 0.128, 0.112) * lerp(0.55, 1.12, lerp(0.6, fold, fineHair)), lid * 0.9); // pale lids, so the lash line shows that it is shut
                    }
                    [branch] if (nose > 0.0) hair = lerp(hair, float3(0.0720, 0.0620, 0.0590) * lerp(0.75, 1.2, FleeceNoise3(p * 2.2)), nose);
                    hair = lerp(hair, float3(0.0015, 0.0008, 0.0008), saturate(cav * 1.2) * (1.0 - ear)); // slits hold no light
                    hair = lerp(hair, float3(0.020, 0.0135, 0.0115), ear * smoothstep(0.2, 0.35, cav) * 0.8);  // skin in the hollow of the ear

                    // Between the two, a grey-brown band where short hair turns to wool.
                    albedo = lerp(float3(0.030, 0.026, 0.022), hair, black);
                    // Every hair is round and laps over the next, and the light finds its sides.
                    float2 g2 = ((h2.rg - 0.5) * coarseHair + (h1.rg - 0.5) * 0.7) * furry;
                    float3 side = across * vy + along * vx;
                    n = normalize(n - (along * g2.x * 1.2 + side * g2.y * 0.8));
                    [branch] if (nose > 0.0)
                    {
                        float3 g; FleeceBillow(p, 0.22, g);
                        g -= n * dot(g, n);
                        n = normalize(n - g * 0.010 * nose * (1.0 - smoothstep(18.0, 60.0, dist)));
                    }
                }
                float open = (1.0 - cav) * (1.0 - cav);
                cav = lerp(smoothstep(0.22, 0.88, cav), cav, max(ear, w)); // a slit is dark inside, not all round it
                float occlusion = 1.0 - 0.85 * cav;
                // The chin settles into the grass: hardly any light gets in where they touch.
                float ground = lerp(0.22, 1.0, smoothstep(-0.1, 1.5, p.y + (strand - 0.5) * 0.5)) * lerp(0.75, 1.0, smoothstep(0.5, 4.5, p.y));
                occlusion *= ground;

                float3 V = normalize(GetWorldSpaceViewDir(p));
                Light L = GetMainLight();
                L.shadowAttenuation = SoftShadow(p, L.direction, strand) * CloudShadow(p);
                // Light off the sunlit fleece and grass fills the dark hair, or shade on it is a hole.
                float fill = face * (1.0 - w);
                L.shadowAttenuation = lerp(L.shadowAttenuation, 1.0, 0.16 * fill);
                float3 col = 0;
                [branch] if (w < 1.0)
                {
                    float ndl = dot(n, L.direction);
                    float wrapped = saturate((ndl + 0.3) / 1.3);
                    float3 light = L.color * L.shadowAttenuation;
                    float3 ambient = SampleSH(n);
                    ambient = lerp(ambient, dot(ambient, float3(0.3, 0.59, 0.11)), 0.45) * float3(1.04, 1.0, 0.92) * (1.0 + 0.15 * fill); // black hair takes little of the meadow's green
                    // Sunlit grass throws a warm green light up under the muzzle, the fleece behind a cream one.
                    float3 sunlit = L.color * CloudShadow(p);
                    float3 bounce = sunlit * (float3(0.160, 0.148, 0.090) * smoothstep(0.80, -1.3, n.y) + float3(0.085, 0.070, 0.050) * saturate(-0.2 - n.x * 0.8)) * ground * open;
                    ambient += bounce;
                    col = albedo * (light * wrapped + ambient) * occlusion;
                    float3 H = normalize(L.direction + V);
                    // Hair sheen: a soft band across the strands (Kajiya-Kay), broken up by them.
                    float3 T = along * vy - across * vx;
                    T = normalize(T - n * dot(T, n) + n0 * (strand - 0.5) * 0.45 + 1e-4);
                    float th = dot(T, H), tv = dot(T, V);
                    float hairy = black * (1.0 - nose) * (1.0 - 0.6 * lid) * (1.0 - w) * occlusion;
                    float gloss = lerp(0.25, 1.75, strand) * saturate(1.0 + 1.2 * deep) * hairy;
                    float sheen = pow(saturate(1.0 - th * th), 14.0) * smoothstep(-0.1, 0.6, dot(n0, L.direction));
                    col += sheen * light * float3(0.0072, 0.0070, 0.0068) * gloss;
                    // The sky and the meadow shine along the hairs too, or in the shade the lie of the coat is lost.
                    float3 skyward = SampleSH(normalize(n0 + V * 0.3 + float3(0, 0.5, 0))) + bounce * 0.5;
                    col += skyward * (0.0088 * pow(saturate(1.0 - tv * tv), 2.0)) * gloss;
                    // And a soft rim that catches the sky.
                    float fres = pow(1.0 - saturate(dot(n, V)), 4.0);
                    col += fres * ambient * 0.055 * (hairy + 0.1);
                    // The nose is wet, the lids only a little: a tight highlight, and the sky in it.
                    float wet = max(nose, lid * 0.25) * saturate(1.0 - cav * 1.6);
                    [branch] if (wet > 0.0)
                    {
                        float ndh = saturate(dot(n, H)), a2 = 0.03, d = ndh * ndh * (a2 - 1.0) + 1.0;
                        float spec = min(a2 / (3.14159 * d * d + 1e-4), 12.0) * 0.045 * saturate(ndl);
                        float3 sky = GlossyEnvironmentReflection(reflect(-V, n), 0.3, 1.0);
                        col += wet * (spec * light + (sky + bounce) * (0.026 + 0.35 * fres));
                    }
                    // Ears glow when the sun shines through them.
                    float through = pow(saturate(dot(V, -L.direction)), 3.0) * saturate(-ndl + 0.3);
                    col += _EarGlow.rgb * through * ear * L.color * 0.036 * lerp(0.45, 1.35, strand);
                }
                // Wool on the head: the same surface, colour and light as the body's fleece.
                float3 dpx = ddx(p), dpy = ddy(p);
                [branch] if (w > 0.0)
                {
                    float3 nWool = n0;
                    float3 ww = FleeceWeights(n0); float tone;
                    float crevice = FleeceSurface(p, dpx, dpy, nWool, dist, ww, FleeceLocks(p + i.slow.xyz * 0.6, dpx, dpy, ww, n0, V, dist, i.slow), i.slow, tone);
                    // The locks themselves must show, or the wool is a flat sponge: the same locks once more, each a metre long.
                    FleeceDetail big = FleeceSample(p + i.slow.xyz * 0.5, dpx, dpy, ww, 7.5);
                    float3 bs = big.slope - nWool * dot(big.slope, nWool);
                    float far = lerp(0.35, 1.0, smoothstep(3.0, 14.0, dist));
                    nWool = normalize(nWool - bs * lerp(0.42, 0.26, smoothstep(14.0, 40.0, dist)) * far);
                    crevice *= lerp(1.0, lerp(lerp(0.62, 0.76, smoothstep(14.0, 40.0, dist)), 1.08, smoothstep(0.10, 0.75, big.height)), far);
                    float3 woolCol = FleeceColor(i.slow, tone + big.tone * 0.10);
                    float3 woolAmbient = SampleSH(nWool) * float3(1.04, 1.0, 0.92) + L.color * CloudShadow(p) * float3(0.060, 0.046, 0.030); // and the glow of the sunlit fleece round it
                    float3 lit = FleeceLit(woolCol, nWool, V, L.direction, L.color * L.shadowAttenuation, woolAmbient, crevice);
                    col = lerp(col, lit * occlusion, w);
                }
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
            #include "Doze.hlsl"
            float3 _LightDirection;
            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float4 color : COLOR; };
            float4 vertShadow(Attributes v) : SV_POSITION
            {
                float3 wp = TransformObjectToWorld(v.positionOS.xyz);
                float3 wn = TransformObjectToWorldNormal(v.normalOS);
                DozeMove(wp, wn, v.color.a);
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
