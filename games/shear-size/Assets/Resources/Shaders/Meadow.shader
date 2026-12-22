// The meadow: CC0 grass and mud textures in world space, sampled twice at different
// scales and rotations so the tiling never shows, a 20 m macro tint, mud round the
// basket, and a baked ground mask (_GroundMask) that darkens and flattens the grass
// where the sheep lies on it and shades the meadow under its bulk.
Shader "ShearSize/Meadow"
{
    Properties
    {
        _GrassDiff ("Grass", 2D) = "white" {}
        _GrassNor ("Grass normal", 2D) = "bump" {}
        _MudDiff ("Mud", 2D) = "white" {}
        _MudNor ("Mud normal", 2D) = "bump" {}
        _GrassTint ("Grass tint", Color) = (1, 1, 1, 1)
        _Fallback ("Colour without textures", Color) = (0.29, 0.33, 0.19, 1)
        _HasTextures ("Has textures", Float) = 0
        _Tile ("Metres per tile", Float) = 2.5
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        CBUFFER_START(UnityPerMaterial)
            float4 _GrassTint;
            float4 _Fallback;
            float _HasTextures;
            float _Tile;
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

            TEXTURE2D(_GrassDiff); SAMPLER(sampler_GrassDiff);
            TEXTURE2D(_GrassNor); SAMPLER(sampler_GrassNor);
            TEXTURE2D(_MudDiff); SAMPLER(sampler_MudDiff);
            TEXTURE2D(_MudNor); SAMPLER(sampler_MudNor);
            TEXTURE2D(_GroundMask); SAMPLER(sampler_GroundMask);
            float4 _GroundMaskRect; // x0, z0, 1/width, 1/depth

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float fogFactor : TEXCOORD1;
                float3 normalWS : TEXCOORD2;
            };

            #include "FleeceNoise.hlsl"

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.fogFactor = ComputeFogFactor(o.positionCS.z);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                return o;
            }

            float3 Unpack(float4 t) { return UnpackNormal(t); }

            half4 frag(Varyings i) : SV_Target
            {
                float3 p = i.positionWS;
                float2 uv1 = p.xz / _Tile;
                float2 uv2 = float2(p.x * 0.8 - p.z * 0.6, p.x * 0.6 + p.z * 0.8) / (_Tile * 2.7) + 0.31;
                float macro = FleeceNoise3(float3(p.xz * 0.05, 0)) * 0.6 + FleeceNoise3(float3(p.xz * 0.013, 3)) * 0.4;
                float blend12 = smoothstep(0.3, 0.7, FleeceNoise3(float3(p.xz * 0.11, 7)));

                float2 m = (p.xz - _GroundMaskRect.xy) * _GroundMaskRect.zw;
                float4 mask = (all(m > 0) && all(m < 1)) ? SAMPLE_TEXTURE2D(_GroundMask, sampler_GroundMask, m) : float4(1, 0, 0, 0);
                float shade = mask.r;   // 1 open meadow, lower under and beside the sheep
                float trample = mask.g; // flattened, darker grass right at the fleece
                float mudMask = mask.b; // trodden mud round the basket and paths

                float3 grass, mud, nG, nM;
                if (_HasTextures > 0.5)
                {
                    grass = lerp(SAMPLE_TEXTURE2D(_GrassDiff, sampler_GrassDiff, uv1).rgb, SAMPLE_TEXTURE2D(_GrassDiff, sampler_GrassDiff, uv2).rgb, blend12);
                    mud = lerp(SAMPLE_TEXTURE2D(_MudDiff, sampler_MudDiff, uv1 * 1.3).rgb, SAMPLE_TEXTURE2D(_MudDiff, sampler_MudDiff, uv2 * 1.3).rgb, blend12);
                    nG = normalize(lerp(Unpack(SAMPLE_TEXTURE2D(_GrassNor, sampler_GrassNor, uv1)), Unpack(SAMPLE_TEXTURE2D(_GrassNor, sampler_GrassNor, uv2)), blend12));
                    nM = Unpack(SAMPLE_TEXTURE2D(_MudNor, sampler_MudNor, uv1 * 1.3));
                }
                else
                {
                    grass = _Fallback.rgb; mud = float3(0.2, 0.16, 0.11); nG = float3(0, 0, 1); nM = nG;
                }
                // The CC0 texture is a dry upland; recolour it to the grass cards' summer green
                // so the 40 m edge of the instanced grass disappears.
                float lum = dot(grass, float3(0.3, 0.59, 0.11));
                grass = lerp(grass, lum * float3(0.26, 0.50, 0.09), 0.9); // about sRGB (70, 96, 40) under the grass
                grass *= _GrassTint.rgb * lerp(0.82, 1.12, macro);
                grass = lerp(grass, grass * float3(0.78, 0.8, 0.62), trample * 0.7);
                float mudN = saturate(mudMask + (FleeceNoise3(float3(p.xz * 0.9, 1)) - 0.5) * 0.8 * mudMask);
                float3 albedo = lerp(grass, mud, smoothstep(0.3, 0.7, mudN));
                float3 nT = normalize(lerp(nG, nM, mudN));
                float3 n = normalize(float3(nT.x, nT.z, nT.y)); // tangent space on a flat ground: x, y(up), z
                n = normalize(normalize(i.normalWS) + float3(n.x, 0, n.z)); // the distant hills slope

                Light L = GetMainLight(TransformWorldToShadowCoord(p));
                L.shadowAttenuation *= CloudShadow(p);
                float ndl = saturate(dot(n, L.direction));
                float3 ambient = SampleSH(float3(0, 1, 0));
                float3 col = albedo * (L.color * L.shadowAttenuation * ndl * lerp(0.35, 1.0, shade) + ambient * lerp(0.45, 1.0, shade));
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
