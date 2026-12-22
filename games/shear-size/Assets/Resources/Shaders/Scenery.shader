// Walls, rocks, the bridge, fences and trunks from tools/blender/scenery.py. Vertex colour: RGB the
// albedo (sRGB) with the soft shade of its joints in it; A below 0.5 limestone, twice A how much moss
// grows on it, above 0.5 timber (0.7 with upright grain, 0.9 lying) or iron. Up close the stone gets grit, bedding lines and lichen that a
// vertex cannot carry; all of it fades out before it could shimmer.
Shader "ShearSize/Scenery"
{
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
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

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float4 color : COLOR; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                float4 color : TEXCOORD2;
            };

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.color = v.color;
                return o;
            }

            // Value noise with its slope: x the height 0..1, yzw how it rises.
            float4 Bumps(float3 x)
            {
                float3 i = floor(x), f = frac(x), u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
                float a = FleeceHash3(i), b = FleeceHash3(i + float3(1,0,0)), c = FleeceHash3(i + float3(0,1,0)), d = FleeceHash3(i + float3(1,1,0));
                float e = FleeceHash3(i + float3(0,0,1)), g = FleeceHash3(i + float3(1,0,1)), h = FleeceHash3(i + float3(0,1,1)), k = FleeceHash3(i + float3(1,1,1));
                float k1 = b - a, k2 = c - a, k3 = e - a, k4 = a - b - c + d, k5 = a - c - e + h, k6 = a - b - e + g, k7 = -a + b + c - d + e - g - h + k;
                return float4(a + k1 * u.x + k2 * u.y + k3 * u.z + k4 * u.x * u.y + k5 * u.y * u.z + k6 * u.z * u.x + k7 * u.x * u.y * u.z,
                    du * float3(k1 + k4 * u.y + k6 * u.z + k7 * u.y * u.z, k2 + k5 * u.z + k4 * u.x + k7 * u.z * u.x, k3 + k6 * u.x + k5 * u.y + k7 * u.x * u.y));
            }

            half4 frag(Varyings i) : SV_Target
            {
                float3 p = i.positionWS, n = normalize(i.normalWS), geo = n;
                float3 albedo = pow(saturate(i.color.rgb), 2.2);
                float dist = distance(p, _WorldSpaceCameraPos);
                float stone = step(i.color.a, 0.5), moss = saturate(i.color.a * 2.0) * stone, rough = 0.92;
                // Stone and old timber are darker than they look on paper; at full strength they outshone the wool.
                albedo *= lerp(0.46, 0.52, stone);
                float near = saturate(1.0 - dist / 34.0), close = saturate(1.0 - dist / 9.0);

                float broad = FleeceNoise3(p * 1.7 + 3.1);
                albedo *= lerp(0.82, 1.16, broad);
                if (near > 0.0)
                {
                    // Pitted, weathered stone: bedding lines a finger apart and grit between them.
                    float4 lump = Bumps(p * float3(9.0, 15.0, 9.0) + 1.7);
                    float3 slope = lump.yzw * float3(0.6, 1.0, 0.6) * 0.22 * stone;
                    albedo *= 1.0 + (lump.x - 0.5) * 0.5 * near * stone;
                    // Weathered timber: dark and silvered streaks along the grain. Rails lie, posts and trunks (A below 0.8) stand.
                    float grain = FleeceNoise3(p * (i.color.a > 0.8 ? float3(1.9, 58.0, 1.9) : float3(52.0, 1.7, 52.0))) - 0.5;
                    albedo *= 1.0 + grain * 1.05 * near * (1.0 - stone);
                    if (close > 0.0)
                    {
                        float4 grit = Bumps(p * lerp(float3(75.0, 75.0, 75.0), float3(48.0, 60.0, 48.0), stone));
                        slope += grit.yzw * 0.20 * close * stone;
                        albedo *= 1.0 + (grit.x - 0.5) * 0.34 * close;
                    }
                    n = normalize(n - (slope - geo * dot(slope, geo)) * near);
                    // Lichen: pale crusts the size of a coin to a palm, and here and there an orange one.
                    float crust = FleeceNoise3(p * 19.0 + 31.0) * 0.55 + FleeceNoise3(p * 47.0) * 0.45;
                    float where_ = FleeceNoise3(p * 1.1 + 17.0);
                    float pale = smoothstep(0.58, 0.74, crust + (where_ - 0.5) * 0.35) * stone * near;
                    albedo = lerp(albedo, dot(albedo, 0.333) * 1.1 + float3(0.050, 0.053, 0.042), pale * 0.6);
                    float gold = smoothstep(0.72, 0.80, FleeceNoise3(p * 27.0 + 71.0) * 0.75 + (0.62 - where_) * 0.55) * stone * near;
                    albedo = lerp(albedo, float3(0.20, 0.115, 0.028) * (0.6 + crust * 0.6), gold * 0.5);
                }
                // Moss holds on to ledges and hollows, thickest where the model says.
                float tuft = FleeceNoise3(p * 6.5) * 0.65 + FleeceNoise3(p * 23.0) * 0.35;
                float grown = smoothstep(0.52, 0.72, moss * 0.62 + saturate(geo.y) * 0.22 * step(0.04, moss) + (tuft - 0.5) * 0.9);
                albedo = lerp(albedo, lerp(float3(0.024, 0.030, 0.008), float3(0.082, 0.083, 0.020), tuft), grown * 0.88);

                Light L = GetMainLight(TransformWorldToShadowCoord(p));
                L.shadowAttenuation *= CloudShadow(p);
                float3 V = normalize(_WorldSpaceCameraPos - p);
                float ndl = saturate(dot(n, L.direction));
                float3 H = normalize(L.direction + V);
                float a2 = rough * rough * rough * rough, d = dot(n, H) * dot(n, H) * (a2 - 1.0) + 1.0;
                float spec = a2 / (3.14159 * d * d + 1e-4) * 0.035;
                // Skylight, and the green light that the sunny grass throws back at an upright face.
                float3 ambient = SampleSH(n) + float3(0.050, 0.058, 0.022) * L.color * saturate(0.55 - 0.45 * n.y);
                float3 col = albedo * (L.color * L.shadowAttenuation * ndl + ambient) + spec * L.color * ndl * L.shadowAttenuation;
                return half4(Haze(col, p), 1);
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
                float3 wn = TransformObjectToWorldNormal(v.normalOS);
                // The far model casts for the near one too: drawn in a little, it never darkens a stone that stands proud.
                float3 wp = TransformObjectToWorld(v.positionOS.xyz) - wn * 0.03;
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
