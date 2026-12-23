// The Baa-bot (tools/blender/bots.py): blue enamel on pressed steel that has worked for years
// on a sheep. Vertex colour is the albedo (sRGB); its alpha says what it is and how near an edge:
// 0 the lamp, 0.06 the status light, 0.15-0.30 rubber, 0.42-0.60 bare steel, 0.75-1 paint.
// The paint is faded on top and chipped to primer and metal along the edges and seams; grease
// from the wool darkens the foot, dust lies on top. A clear coat and the metal mirror the sky.
// Close up it costs four noises, far off two and no fine ones: the same look, averaged.
Shader "ShearSize/Bot"
{
    Properties
    {
        _Wear ("How worn, 0 new", Range(0, 1.5)) = 1
        _Coat ("Shine of the paint", Range(0, 1)) = 0.8
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        CBUFFER_START(UnityPerMaterial)
            float _Wear;
            float _Coat;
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
            #include "FleeceNoise.hlsl"

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; half4 color : COLOR; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                float3 positionOS : TEXCOORD2;
                half4 color : TEXCOORD3;
                half3 ambient : TEXCOORD4;
            };

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                // The lamp never gets smaller than a few pixels, so it can be found from across the sheep.
                // Close by it is a good deal smaller, or on a steep wall, where the antenna leans at the player, it is a ball in their face.
                if (v.color.a < 0.02) { float far = distance(o.positionWS, _WorldSpaceCameraPos); o.positionWS += normalize(o.normalWS) * (0.003 * far - 0.034 * (1.0 - smoothstep(1.5, 5.0, far))); }
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.positionOS = v.positionOS.xyz;
                o.color = v.color;
                o.ambient = SampleSH(normalize(o.normalWS));
                return o;
            }

            half4 frag(Varyings i) : SV_Target
            {
                half3 base = pow(saturate(i.color.rgb), 2.2);
                half a = i.color.a;
                if (a < 0.02)
                {
                    float blink = smoothstep(0.35, 0.8, sin(_Time.y * 5.2));
                    return half4(base * lerp(0.7, lerp(2.0, 7.0, smoothstep(1.5, 6.0, distance(i.positionWS, _WorldSpaceCameraPos))), blink), 1);
                }
                if (a < 0.1) return half4(base * (0.5 + 1.5 * saturate(dot(normalize(i.normalWS), normalize(_WorldSpaceCameraPos - i.positionWS)))), 1);

                half paint = a > 0.67 ? 1.0 : 0.0, steel = (a > 0.36 ? 1.0 : 0.0) - paint, rubber = 1.0 - paint - steel;
                half edge = saturate(paint > 0.5 ? (a - 0.75) * 4.0 : steel > 0.5 ? (a - 0.42) * 5.55 : (a - 0.15) * 6.67);
                float3 n = normalize(i.normalWS), toEye = _WorldSpaceCameraPos - i.positionWS;
                float dist = length(toEye); float3 V = toEye / dist;
                half up = saturate(n.y);

                // Wear, in the bot's own space so it travels with it. Each bot has its number, and so its own scuffs.
                float3 p = i.positionOS, own = p + (unity_RendererUserValue % 64u) * float3(3.7, 1.9, 5.3);
                half broad = FleeceNoise3(own * 4.3 + 5.0), mid = FleeceNoise3(own * 19.0 + 31.0), fine = 0.5, grit = 0.5;
                half close = 1.0 - smoothstep(7.0, 14.0, dist);
                [branch] if (close > 0.0)
                {
                    fine = lerp(0.5, FleeceNoise3(own * 78.0 + 11.0), close);
                    // Fine scratches, drawn out the way it drives.
                    grit = lerp(0.5, FleeceNoise3(p * float3(330.0, 330.0, 24.0)), 1.0 - smoothstep(2.0, 5.0, dist));
                }

                // The enamel: sun-bleached and chalky on top in drifts, never one flat blue.
                half grey = dot(base, half3(0.3, 0.59, 0.11));
                base = lerp(base, lerp(grey.xxx, base, 0.75) * 1.25, paint * _Wear * saturate(up * 0.45 + (broad - 0.5) * 1.1));
                base *= 1.0 + ((mid - 0.5) * 0.26 + (broad - 0.5) * 0.34) * _Wear * (1.0 - 0.4 * steel);

                // Chips: worst on edges and seams, a few strays in the open. Dark primer round bare metal, some of it rusting.
                half rub = edge * (0.40 + 0.62 * broad) + (mid - 0.5) * 0.85 + (fine - 0.5) * 0.55;
                half stray = (mid - 0.70) * 2.6 + (fine - 0.5) * 1.1 + (broad - 0.5) * 1.3;
                rub = max(rub, stray);
                half primer = smoothstep(0.50, 0.56, rub) * paint * _Wear, bare = smoothstep(0.60, 0.68, rub) * paint * _Wear;
                primer = saturate(primer); bare = saturate(bare);
                half rust = 0.8 * smoothstep(0.58, 0.78, fine * 0.55 + broad * 0.45);
                base = lerp(base, half3(0.062, 0.052, 0.046), primer);
                base = lerp(base, lerp(half3(0.56, 0.56, 0.55), half3(0.150, 0.066, 0.030), rust), bare);
                // Bare steel is brushed, darker in the hollows and freckled.
                half freckle = smoothstep(0.70, 0.84, fine * 0.7 + broad * 0.3) * steel * _Wear;
                base = lerp(base * lerp(1.0, 0.72 + 0.4 * mid, steel), half3(0.17, 0.070, 0.028), freckle * 0.55);
                half metal = saturate(steel * (1.0 - 0.8 * freckle) + bare * (1.0 - rust));
                half rough = paint * (0.44 + 0.22 * (0.5 - broad) + 0.10 * up) + steel * (0.36 - 0.10 * edge + 0.22 * (mid - 0.5)) + rubber * 0.78 + (grit - 0.5) * 0.16;
                rough = lerp(rough, lerp(0.38, 0.85, rust), bare);
                base += rubber * (0.030 * edge + 0.020 * (mid - 0.2)) * _Wear; // scuffed grey

                // Dirt: lanolin grease and dust off the fleece, climbing the sides from below; dust on top, wiped off the edges.
                half low = 1.0 - smoothstep(0.03, 0.21, p.y + (0.5 - mid) * 0.10 + (0.5 - broad) * 0.10);
                half grime = saturate(low * (0.55 + 0.6 * mid)) * _Wear * step(0.018, p.y); // the belly is wiped clean by the wool
                half dust = up * smoothstep(0.42, 0.80, broad * 0.6 + mid * 0.25 + fine * 0.15) * (1.0 - 0.7 * edge) * _Wear;
                base = lerp(base, half3(0.150, 0.122, 0.078) * (0.65 + 0.7 * fine), grime * 0.52);
                base = lerp(base, half3(0.42, 0.39, 0.33), dust * 0.17);
                half dull = saturate(grime * 0.8 + dust * 0.55);
                metal *= 1.0 - 0.8 * dull;
                rough = saturate(lerp(rough, 0.80, dull * 0.75));
                half coat = paint * (1.0 - primer) * (1.0 - dull) * _Coat;

                Light L = GetMainLight(TransformWorldToShadowCoord(i.positionWS));
                half lit = L.shadowAttenuation * CloudShadow(i.positionWS);
                half ndl = saturate(dot(n, L.direction));
                half3 sun = L.color * (ndl * lit);
                // Light thrown back up by the sunny wool and grass: the sky alone leaves a belly in the air black.
                half3 bounce = L.color * half3(0.21, 0.185, 0.135) * (saturate(0.5 - 0.5 * n.y) * lerp(0.45, 1.0, lit));
                half3 ambient = i.ambient + bounce;

                float3 H = normalize(L.direction + V);
                float ndh = saturate(dot(n, H)); half fresnel = pow(1.0 - saturate(dot(n, V)), 5.0);
                float a2 = max(0.004, rough * rough * rough * rough), d = ndh * ndh * (a2 - 1.0) + 1.0;
                half3 F0 = lerp(half3(0.04, 0.04, 0.04), base, metal);
                half3 spec = min(a2 / (3.14159 * d * d + 1e-5) * 0.25, 5.0) * F0 * sun;
                // The sky above the horizon, sunlit wool below it.
                float3 R = reflect(-V, n);
                half sky = smoothstep(-0.18, 0.12, R.y);
                half3 mirror = lerp(L.color * half3(0.20, 0.175, 0.13), GlossyEnvironmentReflection(R, rough, 1.0), sky);
                half3 col = base * (1.0 - metal) * (sun + ambient) + spec + mirror * (F0 + (1.0 - rough) * fresnel * 0.5) * lerp(0.5, 1.25, metal);

                // The clear coat over sound paint: a tight glint of the sun and a faint sharp sky.
                [branch] if (coat > 0.01)
                {
                    const float ca2 = 0.0022; // roughness 0.22: buffed, not new
                    float cd = ndh * ndh * (ca2 - 1.0) + 1.0;
                    half cF = 0.07 + 0.75 * fresnel;
                    half3 shine = lerp(L.color * half3(0.20, 0.175, 0.13), GlossyEnvironmentReflection(R, 0.22, 1.0), sky);
                    col += coat * cF * (min(ca2 / (3.14159 * cd * cd + 1e-5) * 0.25, 5.0) * sun + shine);
                }
                return half4(Haze(col, i.positionWS), 1);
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
                float3 wp = TransformObjectToWorld(v.positionOS.xyz), wn = TransformObjectToWorldNormal(v.normalOS);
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
