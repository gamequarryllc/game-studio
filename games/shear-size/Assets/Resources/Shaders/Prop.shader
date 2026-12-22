// Props built in tools/blender/props.py: vertex colour is the albedo (sRGB) and A the
// roughness. Weathering is procedural: grain streaks along the timber, darker
// crevices low down, lichen-grey bleaching on top faces.
Shader "ShearSize/Prop"
{
    Properties
    {
        _Grain ("Grain", Float) = 1
        _Wall ("Building walls: courses, rain streaks, damp", Float) = 0
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        CBUFFER_START(UnityPerMaterial)
            float _Grain;
            float _Wall;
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
                float3 n = normalize(i.normalWS);
                float3 albedo = pow(saturate(i.color.rgb), 2.2);
                float grain = FleeceNoise3(p * float3(1.5, 14.0, 14.0)) * 0.5 + FleeceNoise3(p * float3(14.0, 14.0, 1.5)) * 0.5;
                albedo *= lerp(1.0 - 0.35 * _Grain, 1.0 + 0.2 * _Grain, grain);
                albedo = lerp(albedo, albedo * 0.55, saturate((0.25 - p.y) / 0.25) * 0.6);     // damp and dirt at the foot
                albedo = lerp(albedo, float3(0.32, 0.32, 0.30), saturate(n.y) * 0.25 * _Grain);  // bleached tops
                float ground = 1.0;
                if (_Wall > 0.5)
                {
                    float upright = 1.0 - smoothstep(0.3, 0.6, abs(n.y)), dist = distance(p, _WorldSpaceCameraPos);
                    float along = abs(n.x) > abs(n.z) ? p.z : p.x;
                    // Patches of newer and older wall, and rain streaks running down it.
                    float patches = FleeceNoise3(p * 0.33 + 4.0) * 0.6 + FleeceNoise3(p * float3(1.1, 0.9, 1.1)) * 0.4;
                    albedo *= lerp(0.72, 1.24, patches);
                    float streak = FleeceNoise3(float3(along * 1.7, p.y * 0.16, 5.0));
                    albedo *= lerp(1.0, 0.72, smoothstep(0.5, 0.85, streak) * upright);
                    // Courses 30 cm high with staggered joints, gone before they shimmer.
                    float row = p.y / 0.3, joint = along / 0.8 + 0.5 * fmod(floor(row), 2.0);
                    float line1 = max(smoothstep(0.80, 0.95, abs(frac(row) * 2.0 - 1.0)), smoothstep(0.92, 0.98, abs(frac(joint) * 2.0 - 1.0)));
                    albedo *= 1.0 - 0.28 * line1 * upright * (1.0 - smoothstep(25.0, 70.0, dist));
                    // Splashed and damp near the ground, and shaded where wall meets earth.
                    float foot = 1.0 - smoothstep(0.2, 2.6, p.y + (patches - 0.5) * 1.6);
                    albedo = lerp(albedo, albedo * float3(0.50, 0.54, 0.42), foot * upright * 0.8);
                    ground = lerp(0.45, 1.0, smoothstep(-0.2, 2.2, p.y));
                }
                float rough = i.color.a;

                float3 V = normalize(GetWorldSpaceViewDir(p));
                Light L = GetMainLight(TransformWorldToShadowCoord(p));
                L.shadowAttenuation *= CloudShadow(p);
                float ndl = saturate(dot(n, L.direction));
                float3 H = normalize(L.direction + V);
                float a2 = max(0.02, rough * rough * rough * rough);
                float d = dot(n, H) * dot(n, H) * (a2 - 1.0) + 1.0;
                float spec = a2 / (3.14159 * d * d + 1e-4) * 0.04;
                float3 ambient = SampleSH(n);
                float3 col = albedo * (L.color * L.shadowAttenuation * ndl + ambient * ground) + spec * L.color * ndl * L.shadowAttenuation;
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
