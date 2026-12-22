// The giant cloven hoof (tools/blender/hoof.py): matte, chalky grey keratin with fine streaks
// down the wall and shallow growth rings, a little dried mud and grass stain at the base, and short dark hair
// lying flat on the pastern and lapping over the top of the horn.
// Vertex colour R = height up the wall (0 sole, 1 coronet), G = cleft, B = hair, A = tone of a lock.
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

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float4 color : COLOR; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                float3 positionOS : TEXCOORD2;
                float4 color : TEXCOORD3;
            };

            #include "FleeceNoise.hlsl"

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.positionOS = v.positionOS.xyz;
                o.color = v.color;
                return o;
            }

            half4 frag(Varyings i) : SV_Target
            {
                float3 p = i.positionWS;
                float3 n = normalize(i.normalWS);
                float h = p.y, hair = i.color.b, dist = distance(p, _WorldSpaceCameraPos);
                float2 d2 = p.xz - float2(112.4, 45.0);
                // Along and across the hoof, sheared so that lines on it lean with the front wall.
                float2 l = float2(d2.x * 0.99452 + d2.y * 0.10453, -d2.x * 0.10453 + d2.y * 0.99452);
                float3 s = float3(l.x + 0.55 * h * smoothstep(1.0, 4.5, l.x), l.y, i.color.r);
                float close = 1.0 - smoothstep(10.0, 34.0, dist);

                // Horn and hair share only a narrow seam, so each is worked out just where it shows.
                float3 albedo = 0; float smooth = _Smoothness;
                [branch] if (hair < 1.0)
                {
                    // Matte grey keratin: broad soft clouding and fine streaks down the wall.
                    float band = FleeceNoise3(float3(s.x * 0.8, s.z * 1.3, s.y * 0.8));
                    float lines = 0.5, fine = 0.5;
                    [branch] if (close > 0.0)
                    {
                        float3 lq = float3(s.x * 7.0, s.z * 0.8, s.y * 7.0);
                        lines = lerp(0.5, FleeceNoise3(lq), close);
                        fine = lerp(0.5, FleeceNoise3(lq * float3(3.1, 1.6, 3.1) + 9.0), close);
                    }
                    albedo = lerp(_HornColor.rgb, _StreakColor.rgb, smoothstep(0.25, 0.85, band) * 0.6);
                    albedo *= lerp(0.70, 1.30, lines) * lerp(0.80, 1.20, fine);
                    // Shallow growth rings, parallel to the coronet, and a dark rim right under the hair.
                    float ringAt = s.z * 38.0 + 1.6 * FleeceNoise3(p * 0.8);
                    float ring = 0.5 + 0.5 * sin(ringAt);
                    albedo *= lerp(0.93, 1.04, ring);
                    albedo = lerp(albedo, float3(0.011, 0.010, 0.010), smoothstep(0.80, 0.99, s.z + (lines - 0.5) * 0.16) * 0.8); // stained dark where the hair begins
                    // The worn lower edge is paler, with a ragged, chipped line.
                    float worn = 1.0 - smoothstep(0.05, 0.26, s.z + (fine - 0.5) * 0.16 + (band - 0.5) * 0.14);
                    albedo = lerp(albedo, _StreakColor.rgb * lerp(0.9, 1.7, fine), worn * 0.65);
                    smooth *= lerp(0.92, 1.05, lines);
                    // A few hairline chips along the worn edge.
                    [branch] if (s.z < 0.3)
                    {
                        float crack = (1.0 - smoothstep(0.0, 0.03, abs(FleeceNoise3(float3(s.x * 1.5, s.z * 0.8, s.y * 1.5) + 31.0) - 0.5))) * (1.0 - smoothstep(0.05, 0.3, s.z));
                        albedo *= 1.0 - 0.45 * crack;
                    }

                    // Dried mud caked at the base: a ragged, crumbly edge with runs and splashes above it.
                    float mud = 0.0;
                    [branch] if (h < 1.4) // neither mud nor grass stain reaches higher
                    {
                        float crumb = FleeceNoise3(p * 13.0 + 3.0) * 0.6 + FleeceNoise3(p * 31.0 + 8.0) * 0.4;
                        float clump = FleeceNoise3(p * 2.3 + 21.0), runs = FleeceNoise3(float3(s.x * 5.0, h * 0.7, s.y * 5.0) + 12.0);
                        mud = smoothstep(-0.16, 0.20, 0.12 + clump * 0.55 + (runs - 0.4) * 0.5 + (crumb - 0.5) * 0.5 - h);
                        float splash = smoothstep(0.70, 0.88, FleeceNoise3(p * 9.0 + 40.0) + (crumb - 0.5) * 0.15) * (1.0 - smoothstep(0.7, 1.4, h));
                        mud = max(mud, splash * 0.55);
                        float3 mudCol = _MudColor.rgb * lerp(0.45, 1.35, crumb) * lerp(0.7, 1.15, clump) * lerp(0.6, 1.0, saturate(h / 0.7));
                        float grass = smoothstep(0.52, 0.80, FleeceNoise3(float3(s.x * 2.6, h * 1.1, s.y * 2.6) + 17.0)) * (1.0 - smoothstep(0.2, 0.9, h));
                        albedo = lerp(albedo, mudCol, mud * 0.92);
                        albedo = lerp(albedo, float3(0.040, 0.050, 0.018), grass * 0.35);
                        smooth *= 1.0 - 0.80 * max(mud, grass * 0.6);
                    }

                    // The rings catch the light a little.
                    n = normalize(n - float3(0, 1, 0) * cos(ringAt) * 0.05 * close * (1.0 - mud) * (1.0 - hair));
                }

                [branch] if (hair > 0.0)
                {
                    // Hair: strands along the digit, dark at the root, sun-browned at the tips.
                    float strand = 0.5;
                    [branch] if (close > 0.0)
                    {
                        float3 hq = float3(p.x * 5.0 + p.y * 5.0, (p.y - p.x) * 1.1, p.z * 9.0);
                        hq += (FleeceNoise3(p * 1.3) - 0.5) * 2.0;
                        strand = lerp(0.5, FleeceNoise3(hq) * 0.55 + FleeceNoise3(hq * float3(2.3, 1.7, 2.3) + 5.0) * 0.45, close);
                    }
                    float3 hairCol = lerp(float3(0.0060, 0.0056, 0.0056), float3(0.026, 0.021, 0.018), smoothstep(0.25, 1.0, strand * 0.6 + (i.color.a - 0.5) * 0.8 + 0.18));
                    hairCol = lerp(float3(0.27, 0.24, 0.195) * lerp(0.4, 1.15, strand), hairCol, sqrt(saturate(i.color.r))); // into the leg's wool
                    albedo = lerp(albedo, hairCol, hair);
                    smooth *= 1.0 - 0.75 * hair;
                }
                // The band of horn under the hanging locks is shaded.
                float under = (1.0 - hair) * smoothstep(0.86, 1.0, s.z);
                float occlusion = (1.0 - 0.82 * i.color.g) * (1.0 - 0.55 * under) * lerp(0.55, 1.0, saturate(h / 0.6));

                float3 V = normalize(GetWorldSpaceViewDir(p));
                Light L = GetMainLight(TransformWorldToShadowCoord(p));
                L.shadowAttenuation *= CloudShadow(p);
                float ndl = saturate(dot(n, L.direction));
                float3 H = normalize(L.direction + V);
                float rough = max(0.08, (1.0 - smooth) * (1.0 - smooth));
                float a2 = rough * rough;
                float d = dot(n, H) * dot(n, H) * (a2 - 1.0) + 1.0;
                float ggx = a2 / (3.14159 * d * d + 1e-4);
                float fres = 0.04 + 0.96 * pow(1.0 - saturate(dot(n, V)), 5.0);
                float3 spec = ggx * 0.04 * L.color * ndl * L.shadowAttenuation * lerp(0.16, 0.03, hair);
                float3 env = 0;
                [branch] if (hair < 1.0)
                {
                    float3 envRaw = GlossyEnvironmentReflection(reflect(-V, n), 1.0 - smooth, occlusion);
                    env = dot(envRaw, float3(0.3, 0.59, 0.11)) * float3(0.9, 0.86, 0.8) * fres * 0.20 * (1.0 - hair); // neutral, no blue sheen
                }
                float3 ambient = SampleSH(n);
                float3 col = albedo * (L.color * L.shadowAttenuation * ndl + ambient) * occlusion + spec + env;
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
