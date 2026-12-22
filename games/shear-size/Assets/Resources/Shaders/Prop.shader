// Props built in tools/blender/props.py: vertex colour is the albedo (sRGB) and A the
// roughness. Weathering is procedural: grain streaks along the timber, blotches and a
// fine tooth that break up flat vertex colours, earth splashed up from the ground,
// lichen-grey bleaching on top faces. _Weave lays sackcloth over it (the camp's woolsacks).
Shader "ShearSize/Prop"
{
    Properties
    {
        _Grain ("Grain", Float) = 1
        _Wall ("Building walls: courses, rain streaks, damp", Float) = 0
        _Weave ("Sackcloth: a plain weave of coarse yarn", Float) = 0
        _Lamp ("Vertices with alpha 0 are a blinking lamp", Float) = 0
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        CBUFFER_START(UnityPerMaterial)
            float _Grain;
            float _Wall;
            float _Weave;
            float _Lamp;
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
                float3 positionOS : TEXCOORD3;
            };

            #include "FleeceNoise.hlsl"

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                // A lamp never gets smaller than a few pixels, so it can be found from across the sheep.
                if (_Lamp > 0.5 && v.color.a < 0.02) o.positionWS += normalize(o.normalWS) * 0.003 * distance(o.positionWS, _WorldSpaceCameraPos);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.color = v.color;
                o.positionOS = v.positionOS.xyz;
                return o;
            }

            half4 frag(Varyings i) : SV_Target
            {
                float3 p = i.positionWS;
                float3 n = normalize(i.normalWS);
                float3 albedo = pow(saturate(i.color.rgb), 2.2);
                if (_Lamp > 0.5 && i.color.a < 0.02)
                {
                    float blink = smoothstep(0.35, 0.8, sin(_Time.y * 5.2));
                    return half4(albedo * lerp(0.7, 7.0, blink), 1);
                }
                float grain = FleeceNoise3(p * float3(1.5, 14.0, 14.0)) * 0.5 + FleeceNoise3(p * float3(14.0, 14.0, 1.5)) * 0.5;
                albedo *= lerp(1.0 - 0.35 * _Grain, 1.0 + 0.2 * _Grain, grain);
                float rough = i.color.a;
                // What vertex colours cannot carry (critique v4, item 5): blotches a hand or two
                // across, and up close a fine tooth, in the albedo and the roughness. It follows the
                // grain setting, so wool, feathers and leaves (_Grain 0) stay as they were, and is
                // laid on in object space, so it travels with anything that moves.
                float detail = saturate(_Grain * 4.0), blotch = 0.5;
                float dist = distance(p, _WorldSpaceCameraPos);
                if (detail > 0.0)
                {
                    blotch = FleeceNoise3(i.positionOS * 3.1 + 7.3);
                    float tooth = 0.0;
                    if (dist < 9.0) tooth = (FleeceNoise3(i.positionOS * 85.0) - 0.5) * (1.0 - dist / 9.0);
                    albedo *= 1.0 + ((blotch - 0.5) * 0.30 + tooth * 0.22) * detail;
                    rough = saturate(rough + ((0.5 - blotch) * 0.16 + tooth * 0.2) * detail);
                }
                // Damp and dirt at the foot: earth splashed to a ragged line a hand above the ground.
                float splash = saturate((0.25 - p.y) / 0.25 + (blotch - 0.5) * 0.7 * detail);
                albedo = lerp(albedo, albedo * lerp(float3(0.55, 0.55, 0.55), float3(0.60, 0.54, 0.44), detail), splash * 0.6);
                rough = saturate(rough + splash * 0.2 * detail);
                albedo = lerp(albedo, float3(0.32, 0.32, 0.30), saturate(n.y) * 0.25 * _Grain);  // bleached tops
                float ground = 1.0;
                if (_Wall > 0.5)
                {
                    float upright = 1.0 - smoothstep(0.3, 0.6, abs(n.y));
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
                if (_Weave > 0.5)
                {
                    // Hessian: a plain weave of 9 mm yarn, laid on along the surface's main axes (the
                    // sacks have no UVs). Each cell shows the yarn that passes over, lit across its
                    // round back; it fades out before a yarn is narrower than two pixels.
                    float3 an = abs(n);
                    float3 tu = an.x > an.z ? float3(0, 0, 1) : float3(1, 0, 0);
                    float3 tv = float3(0, 1, 0);
                    if (an.y > max(an.x, an.z)) { tu = float3(1, 0, 0); tv = float3(0, 0, 1); }
                    float2 uv = float2(dot(p, tu), dot(p, tv)) * 110.0;
                    float perPixel = dist * 220.0 / (abs(UNITY_MATRIX_P._m11) * _ScreenParams.y);   // yarns per pixel
                    float show = 1.0 - smoothstep(0.28, 0.6, perPixel);
                    float2 cell = floor(uv), f = frac(uv) * 2.0 - 1.0;
                    float over = abs(fmod(cell.x + cell.y, 2.0));          // warp over weft in every other cell
                    float across = lerp(f.y, f.x, over);
                    float yarn = FleeceHash3(float3(lerp(cell.y, cell.x, over), over * 7.0 + 1.0, 3.0));
                    albedo *= lerp(1.0, (0.56 + 0.66 * (1.0 - across * across)) * (0.86 + 0.28 * yarn), show);
                    n = normalize(n + lerp(tv, tu, over) * (across * 0.5 * show));
                }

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
