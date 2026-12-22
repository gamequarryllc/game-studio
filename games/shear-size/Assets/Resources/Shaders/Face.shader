// The sleeping sheep's head (tools/blender/head.py). Vertex colour masks:
// R black face (short dark hair), G wool (forehead and back of the head),
// B cavity (eye slits, nostrils, mouth), A ear (glows pink when the sun is behind it).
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
            };

            #include "FleeceNoise.hlsl"
            #include "Fleece.hlsl"

            float4 _Breath; // y: nostril flare, 0 to 1 (Breathing.cs)

            // The skull's own frame, as in head.py: x poll to muzzle, y to the sheep's left, z up.
            static const float3 HEAD_O = float3(98.0, -0.6, 2.0);
            static const float3 HEAD_U = float3(0.95358, 0.0, 0.30113);
            static const float3 HEAD_L = float3(-0.29655, -0.17365, 0.93909);
            static const float3 HEAD_UP = float3(-0.05229, 0.98481, 0.16559);
            float3 ToHead(float3 p) { p -= HEAD_O; return float3(dot(p, HEAD_U), dot(p, HEAD_L), dot(p, HEAD_UP)); }

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                // Nostrils flare: the wing outside the slit swings out and up.
                float3 l = ToHead(o.positionWS);
                float3 d = (float3(l.x, abs(l.y), l.z) - float3(37.6, 2.9, 7.0)) / float3(2.6, 1.7, 1.7);
                float open = _Breath.y * 0.60 * (1.0 - smoothstep(0.2, 1.0, length(d)));
                o.positionWS += (HEAD_L * sign(l.y) * 0.85 + HEAD_UP * 0.5) * open;
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.color = v.color;
                o.slow = FleeceSlow(o.positionWS);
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
                [branch] if (atNose < 1.2) nose = face * (1.0 - smoothstep(0.55, 1.05, atNose + (FleeceNoise3(p * 1.3) - 0.5) * 0.22));
                float muzzle = smoothstep(25.0, 34.0, l.x);
                float brow = exp(-(eye.x * eye.x / 14.0 + (eye.y - 3.2) * (eye.y - 3.2) / 3.0)) * smoothstep(-5.0, -2.0, eye.z);
                float cheek = exp(-dot((m - float3(20.0, 8.6, 8.0)) / float3(6.0, 5.0, 3.0), (m - float3(20.0, 8.6, 8.0)) / float3(6.0, 5.0, 3.0)));
                float lid = face * (1.0 - smoothstep(0.75, 1.1, length(float2(eye.x / 2.8, (eye.y - 0.1) / 1.7)))) * smoothstep(-3.5, -2.0, eye.z);

                // Short hair lying back from the nose and down the cheeks; down the ear on the ears.
                float3 bend = (float3(FleeceNoise3(p * 0.22), FleeceNoise3(p * 0.22 + 20.0), FleeceNoise3(p * 0.22 + 40.0)) - 0.5) * 2.4;
                float3 lie = ear > 0.5 ? float3(p.y, p.x, p.z) : float3(m.x * 0.94 + m.z * 0.34, m.y, m.z * 0.94 - m.x * 0.34);
                lie += bend;
                float fineHair = 1.0 - smoothstep(14.0, 55.0, dist), coarseHair = 1.0 - smoothstep(50.0, 160.0, dist);
                float3 q1 = float3(lie.x * 1.1, lie.y * 10.0, lie.z * 10.0), q2 = float3(lie.x * 0.35, lie.y * 2.4, lie.z * 2.4) + 9.0;
                float s1 = 0.5, s2 = 0.5;
                [branch] if (fineHair > 0.0) s1 = lerp(0.5, FleeceNoise3(q1), fineHair);
                [branch] if (coarseHair > 0.0) s2 = lerp(0.5, FleeceNoise3(q2), coarseHair);
                float strand = s1 * 0.6 + s2 * 0.4;

                // Under full wool (most of the back of the head) none of the skin shows, so it is not worked out.
                float w = saturate(wool * 1.2);
                float3 albedo = 0, n = n0;
                [branch] if (w < 1.0)
                {
                    // Near black, warming to brown round the muzzle, on the brow and along the cheekbone.
                    float warm = saturate(muzzle * 0.65 + brow * 0.75 + cheek * 0.5 + ear * 0.35) * lerp(0.35, 1.25, FleeceNoise3(p * 0.31 + 6.0));
                    float3 hair = lerp(float3(0.0042, 0.0042, 0.0046), float3(0.0074, 0.0063, 0.0059), saturate(warm));
                    // The breed's face is short, tightly curled wool: soft clumps with dark partings.
                    float3 curlA, curlB;
                    float curl = FleeceBillow(float3(lie.x * 0.38, lie.y, lie.z), 0.62, curlA) * 0.6 + FleeceBillow(p + 7.0, 0.36, curlB) * 0.4;
                    float curly = (1.0 - nose) * (1.0 - lid) * (1.0 - 0.6 * ear);
                    hair *= lerp(1.0, lerp(0.72, 1.30, curl), curly * coarseHair);
                    hair *= lerp(0.5, 1.5, strand);
                    // Bare skin: the eyelids, finely creased along the lid, and the nose, pebbled and wet.
                    [branch] if (lid > 0.0)
                    {
                        float fold = sin((eye.y - 0.24 * eye.x * eye.x * 0.4) * 11.0 + FleeceNoise3(p * 1.7) * 4.0) * 0.5 + 0.5;
                        hair = lerp(hair, float3(0.0085, 0.0068, 0.0062) * lerp(0.7, 1.15, lerp(0.6, fold, fineHair)), lid * 0.85);
                    }
                    [branch] if (nose > 0.0) hair = lerp(hair, float3(0.0230, 0.0205, 0.0200) * lerp(0.75, 1.2, FleeceNoise3(p * 2.2)), nose);
                    hair = lerp(hair, float3(0.0015, 0.0008, 0.0008), saturate(cav * 1.2) * (1.0 - ear)); // slits hold no light
                    hair = lerp(hair, float3(0.020, 0.0135, 0.0115), ear * smoothstep(0.2, 0.35, cav) * 0.8);  // skin in the hollow of the ear

                    // Between the two, a grey-brown band where short hair turns to wool.
                    albedo = lerp(float3(0.030, 0.026, 0.022), hair, black);
                    // Strands tilt the light: one step across the lie of the hair is enough.
                    float tilt = (FleeceNoise3(q1 + float3(0.0, 0.35, 0.35)) - s1) * fineHair + (FleeceNoise3(q2 + float3(0.0, 0.35, 0.35)) - s2) * coarseHair * 0.7;
                    n = normalize(n - (HEAD_UP * 0.8 + HEAD_L * sign(l.y) * 0.5) * tilt * 0.35 * (1.0 - nose) * (1.0 - 0.7 * lid));
                    {
                        float3 g = curlA * coarseHair + curlB * 0.5 * fineHair;
                        g -= n * dot(g, n);
                        n = normalize(n - g * 0.026 * curly * black);
                    }
                    [branch] if (nose > 0.0)
                    {
                        float3 g; FleeceBillow(p, 0.22, g);
                        g -= n * dot(g, n);
                        n = normalize(n - g * 0.010 * nose * (1.0 - smoothstep(18.0, 60.0, dist)));
                    }
                }
                float occlusion = 1.0 - 0.85 * cav;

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
                    float3 ambient = SampleSH(n) * float3(1.04, 1.0, 0.92) * (1.0 + 0.15 * fill);
                    col = albedo * (light * wrapped + ambient) * occlusion;
                    float3 H = normalize(L.direction + V);
                    // Hair sheen: a soft band across the strands (Kajiya-Kay), broken up by them.
                    float3 T = ear > 0.5 ? float3(0, -1, 0) : HEAD_U * 0.94 + HEAD_UP * 0.34;
                    T = normalize(T - n * dot(T, n) + n * (strand - 0.5) * 0.3 + 1e-4);
                    float th = dot(T, H);
                    float sheen = pow(saturate(1.0 - th * th), 9.0) * smoothstep(-0.1, 0.7, dot(n0, L.direction)) * lerp(0.4, 1.4, strand);
                    float hairy = black * (1.0 - nose) * (1.0 - 0.6 * lid) * (1.0 - w) * occlusion;
                    col += sheen * light * float3(0.0034, 0.0036, 0.0040) * hairy;
                    // And a soft rim that catches the sky.
                    float fres = pow(1.0 - saturate(dot(n, V)), 4.0);
                    col += fres * ambient * 0.03 * (hairy + 0.1);
                    // The nose is wet, the lids only a little: a tight highlight, and the sky in it.
                    float wet = max(nose, lid * 0.25) * saturate(1.0 - cav * 1.6);
                    [branch] if (wet > 0.0)
                    {
                        float ndh = saturate(dot(n, H)), a2 = 0.03, d = ndh * ndh * (a2 - 1.0) + 1.0;
                        float spec = min(a2 / (3.14159 * d * d + 1e-4), 12.0) * 0.045 * saturate(ndl);
                        float3 sky = GlossyEnvironmentReflection(reflect(-V, n), 0.3, 1.0);
                        col += wet * (spec * light + sky * (0.018 + 0.35 * fres));
                    }
                    // Ears glow when the sun shines through them.
                    float through = pow(saturate(dot(V, -L.direction)), 3.0) * saturate(-ndl + 0.3);
                    col += _EarGlow.rgb * through * ear * L.color * 0.045;
                }
                // Wool on the head: the same surface, colour and light as the body's fleece.
                float3 dpx = ddx(p), dpy = ddy(p);
                [branch] if (w > 0.0)
                {
                    float3 nWool = n0;
                    float3 ww = FleeceWeights(n0); float tone;
                    float crevice = FleeceSurface(p, dpx, dpy, nWool, dist, ww, FleeceSample(p, dpx, dpy, ww, FLEECE_TILE), i.slow, tone);
                    float3 woolCol = FleeceColor(i.slow, tone);
                    float3 woolAmbient = SampleSH(nWool) * float3(1.04, 1.0, 0.92);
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
