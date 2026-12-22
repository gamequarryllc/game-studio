// The giant cloven hoof (tools/blender/hoof.py): a dark horn wall with fine lines running
// down it and faint growth rings across, darker at the toe, dried mud and grass stain at the
// base, and short dark hair above the coronet with locks hanging over the horn.
// Vertex colour R = height up the wall (0 sole, 1 coronet), G = cleft, B = hair, A = tone of a lock.
Shader "ShearSize/Hoof"
{
    Properties
    {
        _HornColor ("Horn", Color) = (0.19, 0.164, 0.143, 1)
        _StreakColor ("Pale lines", Color) = (0.373, 0.321, 0.26, 1)
        _MudColor ("Dried mud", Color) = (0.313, 0.265, 0.206, 1)
        _Smoothness ("Smoothness", Float) = 0.52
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

            // Where a point sits on the horn: x, y = the spot on the sole its line down the wall
            // starts from, z = how far up the wall. The inverse of wall() in hoof.py.
            float3 OnWall(float3 p)
            {
                float2 d = p.xz - float2(112.4, 45.0);
                float2 l = float2(d.x * 0.99452 + d.y * 0.10453, abs(-d.x * 0.10453 + d.y * 0.99452));
                float t = saturate(l.x / 5.4), v = 0.0;
                for (int k = 0; k < 4; k++)
                {
                    v = saturate(p.y / lerp(1.45, 3.0, smoothstep(-0.1, 1.0, t)));
                    t = saturate((l.x - 0.15 * v) / (5.4 - 2.65 * v));
                }
                return float3(t * 5.4, l.y / (1.0 - 0.16 * v), v);
            }

            half4 frag(Varyings i) : SV_Target
            {
                float3 p = i.positionWS;
                float3 n = normalize(i.normalWS);
                float h = p.y, hair = i.color.b, dist = distance(p, _WorldSpaceCameraPos);
                float3 s = OnWall(p);
                float close = 1.0 - smoothstep(10.0, 34.0, dist);

                // Lines down the wall: broad pale bands, then fine tubules, all following the horn's lean.
                float band = FleeceNoise3(float3(s.x * 1.7, s.z * 0.5, s.y * 1.7));
                float3 lq = float3(s.x * 9.0, s.z * 0.9, s.y * 9.0);
                float line1 = FleeceNoise3(lq), line2 = FleeceNoise3(lq * float3(2.7, 1.6, 2.7) + 9.0);
                float lines = lerp(0.5, line1 * 0.6 + line2 * 0.4, close);
                float toe = smoothstep(2.6, 5.0, s.x) * (1.0 - 0.75 * s.z);
                float3 albedo = lerp(_HornColor.rgb, _StreakColor.rgb, smoothstep(0.45, 0.95, band * 0.55 + lines * 0.55) * 0.75);
                albedo *= lerp(0.45, 1.55, smoothstep(0.25, 0.75, lines));
                albedo = lerp(albedo, albedo * float3(0.50, 0.47, 0.46), toe);
                // Growth rings, parallel to the coronet; a paler, waxy rim of new horn right under the hair.
                float ring = 0.5 + 0.5 * sin(s.z * 58.0 + 2.5 * FleeceNoise3(p * 0.9));
                albedo *= lerp(0.84, 1.08, ring);
                albedo *= lerp(1.0, 1.35, smoothstep(0.80, 0.95, s.z));
                float smooth = _Smoothness * lerp(0.80, 1.12, lines) * lerp(0.9, 1.0, ring);
                // Cracks running up from the ground.
                float crack = (1.0 - smoothstep(0.0, 0.035, abs(FleeceNoise3(float3(s.x * 1.9, s.z * 0.8, s.y * 1.9) + 31.0) - 0.5))) * (1.0 - smoothstep(0.15, 0.5, s.z));
                albedo *= 1.0 - 0.7 * crack;

                // Dried mud caked at the base: a ragged, crumbly edge with runs and splashes above it.
                float crumb = FleeceNoise3(p * 13.0 + 3.0) * 0.6 + FleeceNoise3(p * 31.0 + 8.0) * 0.4;
                float clump = FleeceNoise3(p * 2.3 + 21.0), runs = FleeceNoise3(float3(s.x * 5.0, h * 0.7, s.y * 5.0) + 12.0);
                float mud = smoothstep(-0.05, 0.05, 0.45 + clump * 0.75 + (runs - 0.4) * 0.8 + (crumb - 0.5) * 0.7 - h);
                float splash = smoothstep(0.76, 0.80, FleeceNoise3(p * 9.0 + 40.0) + (crumb - 0.5) * 0.15) * (1.0 - smoothstep(1.1, 2.0, h));
                mud = max(mud, splash * 0.8);
                float3 mudCol = _MudColor.rgb * lerp(0.45, 1.35, crumb) * lerp(0.7, 1.15, clump) * lerp(0.6, 1.0, saturate(h / 0.7));
                float grass = smoothstep(0.52, 0.80, FleeceNoise3(float3(s.x * 2.6, h * 1.1, s.y * 2.6) + 17.0)) * (1.0 - smoothstep(0.7, 1.9, h));
                albedo = lerp(albedo, mudCol, mud * 0.92);
                albedo = lerp(albedo, float3(0.040, 0.050, 0.018), grass * 0.5);
                smooth *= 1.0 - 0.80 * max(mud, grass * 0.6);

                // Relief of the lines, so they catch the light.
                float e = 0.35;
                float gx = FleeceNoise3(lq + float3(e, 0, 0)) - line1, gz = FleeceNoise3(lq + float3(0, 0, e)) - line1;
                n = normalize(n - float3(gx, 0, gz) * 0.55 * close * (1.0 - mud));

                // Hair: strands along the digit, dark at the root, sun-browned at the tips.
                float3 hq = float3(p.x * 5.0 + p.y * 5.0, (p.y - p.x) * 1.1, p.z * 9.0);
                hq += (FleeceNoise3(p * 1.3) - 0.5) * 2.0;
                float strand = lerp(0.5, FleeceNoise3(hq) * 0.55 + FleeceNoise3(hq * float3(2.3, 1.7, 2.3) + 5.0) * 0.45, close);
                float3 hairCol = lerp(float3(0.014, 0.0095, 0.007), float3(0.080, 0.050, 0.030), smoothstep(0.25, 0.9, strand * 0.75 + (i.color.a - 0.5) * 0.7 + 0.15));
                albedo = lerp(albedo, hairCol, hair);
                smooth *= 1.0 - 0.75 * hair;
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
                float3 spec = ggx * 0.04 * L.color * ndl * L.shadowAttenuation * lerp(0.38, 0.05, hair);
                float3 envRaw = GlossyEnvironmentReflection(reflect(-V, n), 1.0 - smooth, occlusion);
                float3 env = dot(envRaw, float3(0.3, 0.59, 0.11)) * float3(0.9, 0.86, 0.8) * fres * 0.9 * (1.0 - hair); // neutral, no blue sheen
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
