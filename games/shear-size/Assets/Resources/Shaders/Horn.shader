// The spiral horns (tools/blender/horns.py). The growth rings are in the mesh, with the colour of each in its
// vertices and in alpha how much sky a point sees past the coil, the head and the neck. HornGrain.png, laid along
// the horn and round it, adds what the mesh is too coarse for: growth lines, fibres, hairline cracks and pits.
// Three reads of it near by, two from 14 m on. In the shade of the coil there is no sun to show any relief, so the light
// off the sunlit fleece and grass is reckoned by which way each ridge faces.
Shader "ShearSize/Horn"
{
    Properties
    {
        _Grain ("HornGrain: RG slope along and round, B height, A tone", 2D) = "gray" {}
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        CBUFFER_START(UnityPerMaterial)
            float4 _Grain_ST;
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
            TEXTURE2D(_Grain); SAMPLER(sampler_Grain);

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float4 color : COLOR; float2 uv : TEXCOORD0; float3 along : TANGENT; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                float4 color : TEXCOORD2; // rgb already linear
                float2 uv : TEXCOORD3;    // tiles of the grain along and round
                float3 along : TEXCOORD4;
            };

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.along = TransformObjectToWorldDir(v.along);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.color = float4(pow(saturate(v.color.rgb), 2.2), v.color.a);
                o.uv = v.uv;
                return o;
            }

            half4 frag(Varyings i) : SV_Target
            {
                float3 p = i.positionWS, n0 = normalize(i.normalWS);
                float dist = distance(p, _WorldSpaceCameraPos), worn = smoothstep(12.0, 24.0, i.uv.x); // the old tip is smooth
                float3 along = normalize(i.along - n0 * dot(i.along, n0)), round = cross(n0, along);
                // The growth lines, about 13 to a metre at the root, and the same grain a good deal larger for clouding. Both are turned
                // by a whole number of tiles only, so they meet where the horn closes.
                half4 mid = SAMPLE_TEXTURE2D(_Grain, sampler_Grain, i.uv), broad = SAMPLE_TEXTURE2D(_Grain, sampler_Grain, i.uv / 3.0 + 0.37);
                float2 slope = (mid.rg - 0.5) * 1.5 + (broad.rg - 0.5) * 0.4;
                float height = mid.b * 0.8 + broad.b * 0.2, tone = (mid.a - 0.5) * 0.5 + (broad.a - 0.5) * 0.4;
                float fine = 1.0 - smoothstep(7.0, 14.0, dist);
                float2 dx = ddx(i.uv) * 5.0, dy = ddy(i.uv) * 5.0;
                [branch] if (fine > 0.0)
                {
                    half4 near = SAMPLE_TEXTURE2D_GRAD(_Grain, sampler_Grain, i.uv * 5.0 + 0.61, dx, dy);
                    slope += (near.rg - 0.5) * 1.5 * fine; height += (near.b - 0.40) * 0.35 * fine; tone += (near.a - 0.5) * 0.5 * fine;
                }
                slope *= lerp(1.0, 0.35, worn);
                float3 n = normalize(n0 - along * slope.x - round * slope.y);
                // Dirt lies in the grooves, and less light gets in there.
                float groove = 1.0 - smoothstep(-0.04, 0.32, height);
                float3 albedo = i.color.rgb * (1.0 + tone * lerp(1.0, 0.6, worn));
                albedo = lerp(albedo, albedo * float3(0.62, 0.56, 0.49), groove * lerp(0.50, 0.25, worn));
                float open = i.color.a * lerp(1.06, 0.72, groove);

                float3 V = normalize(GetWorldSpaceViewDir(p));
                Light L = GetMainLight(TransformWorldToShadowCoord(p));
                float cloud = CloudShadow(p);
                float3 sun = L.color * L.shadowAttenuation * cloud;
                float ndl = saturate(dot(n, L.direction));
                float3 H = normalize(L.direction + V);
                float rough = lerp(0.60, 0.44, worn) + groove * 0.2, a2 = rough * rough * rough * rough, ndh = dot(n, H);
                float d = ndh * ndh * (a2 - 1.0) + 1.0, spec = a2 / (3.14159 * d * d + 1e-4) * 0.04;
                // Sky by the normal, warm light up off the meadow and the wool, and a little across from the lit side of the coil.
                float3 ambient = SampleSH(n) * lerp(0.35, 1.0, open);
                ambient += L.color * cloud * (float3(0.135, 0.128, 0.095) * smoothstep(0.7, -1.0, n.y) + float3(0.095, 0.085, 0.068) * saturate(0.25 - dot(n, L.direction) * 0.75)) * lerp(0.55, 1.0, open);
                float3 col = albedo * (sun * ndl + ambient * lerp(1.0, 0.72, groove)) + spec * sun * ndl;
                float edge = 1.0 - saturate(dot(n, V)); edge *= edge;
                col += ambient * (0.05 * edge * edge * open);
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
                float4 cs = TransformWorldToHClip(ApplyShadowBias(TransformObjectToWorld(v.positionOS.xyz), TransformObjectToWorldNormal(v.normalOS), _LightDirection));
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
