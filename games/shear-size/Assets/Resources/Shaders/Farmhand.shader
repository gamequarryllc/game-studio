// The farmhands (tools/blender/farmhand.py). Vertex colour rgb = albedo (sRGB), a = what it is made of
// (KIND there); uv0 = where the point is on the standing man, so that checks and weave travel with him,
// and w how shaded it is. _Mate (per man, Play/Farmhand.cs) gives the second man other clothes.
Shader "ShearSize/Farmhand"
{
    Properties { _Mate ("The other man's clothes and beard", Float) = 0 }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        CBUFFER_START(UnityPerMaterial)
            float _Mate;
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

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; half4 color : COLOR; float4 rest : TEXCOORD0; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                half3 normalWS : TEXCOORD1;
                float4 rest : TEXCOORD2;
                half4 color : TEXCOORD3;
            };

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.rest = v.rest; o.color = v.color;
                return o;
            }

            // One stripe of the check every `every` metres, `wide` of it broad, softened to a pixel.
            half Stripe(float x, float every, float wide, float blur)
            {
                float d = abs(frac(x / every) - 0.5) * every;
                return 1.0 - smoothstep(wide * 0.5 - blur, wide * 0.5 + blur, d);
            }

            half4 frag(Varyings i) : SV_Target
            {
                float3 p = i.positionWS, r = i.rest.xyz;
                half3 n = normalize(i.normalWS);
                float3 toEye = GetWorldSpaceViewDir(p); float dist = length(toEye); half3 V = toEye / dist;
                half k = i.color.a, sky = i.rest.w;
                half3 albedo = pow(saturate(i.color.rgb), 2.2);
                half shirt = step(0.10, k) * step(k, 0.20), tweed = step(0.20, k) * step(k, 0.30), cloth = step(0.10, k) * step(k, 0.40);
                half skin = step(k, 0.10), rubber = step(0.50, k) * step(k, 0.60), hair = step(0.60, k) * step(k, 0.70), eye = step(0.90, k), steel = step(0.80, k) * step(k, 0.90);
                float blur = max(0.0008, dist * 0.0009);      // about a pixel, in metres

                // The other man: a blue shirt, a grey waistcoat and a brown beard.
                albedo = lerp(albedo, albedo * half3(0.36, 0.25, 0.17), hair * _Mate);
                albedo = lerp(albedo, dot(albedo, half3(0.3, 0.5, 0.2)) * half3(0.78, 0.88, 1.02), tweed * _Mate);
                albedo = lerp(albedo, albedo.r * half3(1.15, 0.72, 0.16), step(0.30, k) * step(k, 0.40) * step(1.25, r.y) * _Mate);     // his kerchief
                if (shirt > 0.5)
                {
                    // A tattersall check: broad bands crossing, a thin line between them.
                    half3 band = lerp(half3(0.40, 0.075, 0.055), half3(0.075, 0.15, 0.33), _Mate), thin = lerp(half3(0.09, 0.07, 0.05), half3(0.30, 0.10, 0.05), _Mate);
                    float u = r.x + r.z * 0.9, fade = 1.0 - smoothstep(0.012, 0.03, blur);
                    half a = Stripe(r.y, 0.046, 0.019, blur), b = Stripe(u, 0.046, 0.019, blur);
                    half c = max(Stripe(r.y + 0.023, 0.046, 0.0035, blur), Stripe(u + 0.023, 0.046, 0.0035, blur));
                    albedo = lerp(albedo * (0.6 + 0.6 * band), lerp(lerp(albedo, band, 0.5 * a + 0.42 * b), thin, 0.6 * c), fade);
                }
                // Up close: herringbone in the tweed, the tooth of cloth, pores, hairs, scuffs.
                half close = 1.0 - smoothstep(2.0, 7.0, dist);
                half blotch = FleeceNoise3(r * 9.0 + 3.1);
                albedo *= 0.86 + 0.28 * blotch;
                if (close > 0.0)
                {
                    float3 q = lerp(r * 420.0, float3(r.x * 330.0, r.y * 90.0, r.z * 330.0), hair);
                    half tooth = FleeceNoise3(q) - 0.5;
                    half bone = tweed * (Stripe(r.y + abs(frac((r.x + r.z) / 0.024) - 0.5) * 0.024, 0.006, 0.003, 0.0012) - 0.5);
                    albedo *= 1.0 + close * (tooth * (0.55 * cloth + 1.1 * hair + 0.12 * skin + 0.25 * (1.0 - cloth - hair - skin)) + bone * 0.30);
                }

                Light L = GetMainLight(TransformWorldToShadowCoord(p));
                half sun = L.shadowAttenuation * CloudShadow(p);
                half ndl = dot(n, L.direction);
                // Cloth and skin carry the light a little round the edge; skin turns red there.
                half wrap = lerp(0.12, 0.30, skin);
                half3 lit = saturate((ndl + wrap * half3(1.0, lerp(1.0, 0.45, skin), lerp(1.0, 0.30, skin))) / (1.0 + wrap)) * sun * lerp(1.0, sky, 0.35);
                half3 H = normalize(L.direction + V); half nh = saturate(dot(n, H)), fresnel = pow(1.0 - saturate(dot(n, V)), 4.0);
                half3 col = albedo * (L.color * lit + SampleSH(n) * sky);
                half gloss = rubber * (pow(nh, 50.0) * 0.30 + pow(nh, 10.0) * 0.03) + eye * pow(nh, 200.0) * 2.0 + steel * pow(nh, 40.0) * 0.8 + skin * pow(nh, 18.0) * 0.035 + step(0.40, k) * step(k, 0.50) * pow(nh, 14.0) * 0.03;
                col += L.color * sun * gloss * saturate(ndl * 4.0);
                col += SampleSH(reflect(-V, n)) * sky * (fresnel * (0.05 * cloth + 0.10 * rubber + 0.12 * hair * albedo + 0.03 * skin) + 0.04 * eye);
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
