// The sleeping sheep's head (tools/blender/head.py). Vertex colour masks:
// R black face (short dark hair), G wool (forehead and back of the head),
// B cavity (eye slits, nostrils, mouth), A ear (glows pink when the sun is behind it).
Shader "ShearSize/Face"
{
    Properties
    {
        _HairColor ("Face hair", Color) = (0.048, 0.039, 0.034, 1)
        _EarGlow ("Ear glow", Color) = (0.55, 0.25, 0.21, 1)
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        CBUFFER_START(UnityPerMaterial)
            float4 _HairColor;
            float4 _EarGlow;
        CBUFFER_END
        float4 _FleeceTipG, _FleeceDeepG; // globals, set from the Fleece material by WorldBuilder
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
            #pragma multi_compile_fog
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float4 color : COLOR; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                float4 color : TEXCOORD2;
                float fogFactor : TEXCOORD3;
            };

            #include "FleeceNoise.hlsl"

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.color = v.color;
                o.fogFactor = ComputeFogFactor(o.positionCS.z);
                return o;
            }

            half4 frag(Varyings i) : SV_Target
            {
                float3 p = i.positionWS;
                float3 n0 = normalize(i.normalWS);
                float dist = distance(p, _WorldSpaceCameraPos);
                float black = i.color.r, wool = i.color.g, cav = i.color.b, ear = i.color.a;

                // Short hair: fine noise breaks up the black so it reads as hair, not rubber.
                float hairN = FleeceNoise3(p * float3(3.0, 9.0, 3.0)) * 0.6 + FleeceNoise3(p * 0.4) * 0.4;
                float3 hair = _HairColor.rgb * lerp(0.75, 1.5, hairN);
                // Between the two, a grey-brown band where short hair turns to wool.
                float w = saturate(wool * 1.2);
                float3 albedo = lerp(float3(0.12, 0.105, 0.09), hair, black);
                float3 n = n0;
                float occlusion = 1.0 - 0.85 * cav;

                float3 V = normalize(GetWorldSpaceViewDir(p));
                Light L = GetMainLight(TransformWorldToShadowCoord(p));
                L.shadowAttenuation *= CloudShadow(p);
                float ndl = dot(n, L.direction);
                float wrapped = saturate((ndl + 0.3) / 1.3);
                float3 ambient = SampleSH(n) * float3(1.04, 1.0, 0.92);
                float3 col = albedo * (L.color * L.shadowAttenuation * wrapped + ambient) * occlusion;
                // Hair sheen: a soft rim that catches the sky, strongest on the black hair.
                float rim = pow(1.0 - saturate(dot(n, V)), 3.0);
                col += rim * (0.25 * black + 0.05) * float3(0.26, 0.24, 0.22) * occlusion;
                // Damp nose: a tight highlight on the muzzle cavity surroundings.
                float3 H = normalize(L.direction + V);
                // Damp nose: only near the nostrils and lips (the cavity mask), not over the whole face.
                float damp = saturate(cav * 2.0);
                col += pow(saturate(dot(n, H)), 60.0) * 0.18 * damp * black * L.color * L.shadowAttenuation * (1.0 - w);
                // Ears glow when the sun shines through them.
                float through = pow(saturate(dot(V, -L.direction)), 3.0) * saturate(-ndl + 0.3);
                col += _EarGlow.rgb * through * ear * L.color * 0.12;
                // Wool on the head: the same surface, colour and light as the body's fleece.
                [branch] if (w > 0.0)
                {
                    float3 nWool = n0;
                    float crevice = FleeceFarSurface(p, nWool, dist);
                    float3 woolCol = lerp(_FleeceTipG.rgb, _FleeceDeepG.rgb, FleeceMottle(p));
                    float3 woolAmbient = SampleSH(nWool) * float3(1.04, 1.0, 0.92);
                    float3 lit = FleeceFarLit(woolCol, nWool, V, L.direction, L.color * L.shadowAttenuation, woolAmbient, crevice);
                    col = lerp(col, lit * occlusion, w);
                }
                col = MixFog(col, i.fogFactor);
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
