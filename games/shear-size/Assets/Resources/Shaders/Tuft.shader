// Loose wool: tufts in the air, the armful being carried, the pile in the basket. A lumpy
// ball wearing the fleece's own locks, torn open along its outline so it is fluff, not popcorn.
Shader "ShearSize/Tuft"
{
    Properties
    {
        _BaseColor ("Colour", Color) = (0.8, 0.8, 0.78, 1)
        _Detail ("Size of the fleece pattern", Float) = 2.6
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "TransparentCutout" "Queue" = "AlphaTest" }
        Cull Off
        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_instancing
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE _MAIN_LIGHT_SHADOWS_SCREEN
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            #include "FleeceNoise.hlsl"
            #include "Fleece.hlsl"
            float _Detail;
            UNITY_INSTANCING_BUFFER_START(Props)
                UNITY_DEFINE_INSTANCED_PROP(float4, _BaseColor)
            UNITY_INSTANCING_BUFFER_END(Props)

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float2 uv : TEXCOORD0; UNITY_VERTEX_INPUT_INSTANCE_ID }; // uv: how deep in the shade, how creamy; 0 on meshes without
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                float3 positionOS : TEXCOORD2;
                float3 normalOS : TEXCOORD3;
                half2 uv : TEXCOORD4;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            Varyings vert(Attributes v)
            {
                Varyings o;
                UNITY_SETUP_INSTANCE_ID(v);
                UNITY_TRANSFER_INSTANCE_ID(v, o);
                o.positionOS = v.positionOS.xyz;
                o.normalOS = v.normalOS; o.uv = v.uv;
                // A little bigger than the mesh: the torn edge eats some of it away again.
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz * 1.25);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                return o;
            }

            half4 frag(Varyings i) : SV_Target
            {
                UNITY_SETUP_INSTANCE_ID(i);
                float3 n = normalize(i.normalWS), V = normalize(GetWorldSpaceViewDir(i.positionWS));
                float3 q = i.positionOS;
                FleeceDetail d = FleeceSample(q, ddx(q), ddy(q), FleeceWeights(normalize(i.normalOS)), _Detail);
                float facing = abs(dot(n, V));
                clip(facing + (d.height - 0.62) * 0.9 - 0.18);
                float3 slope = d.slope.x * normalize(unity_ObjectToWorld._m00_m10_m20) + d.slope.y * normalize(unity_ObjectToWorld._m01_m11_m21) + d.slope.z * normalize(unity_ObjectToWorld._m02_m12_m22);
                slope -= n * dot(slope, n);
                n = normalize(n - slope * 0.5);
                Light L = GetMainLight(TransformWorldToShadowCoord(i.positionWS));
                float3 light = L.color * L.shadowAttenuation * CloudShadow(i.positionWS);
                float3 ambient = SampleSH(n);
                // Loose clean wool is full of light: warm, as inside a cut, not blue off the sky.
                ambient = dot(ambient, float3(0.3, 0.59, 0.11)) * float3(1.10, 1.02, 0.92) + L.color * 0.10;
                float open = 0.80 * lerp(0.55, 1.08, smoothstep(0.15, 0.85, d.height)) * (1.0 - i.uv.x);
                float3 col = FleeceLit(UNITY_ACCESS_INSTANCED_PROP(Props, _BaseColor).rgb * lerp(1.0, float3(1.0, 0.93, 0.80), i.uv.y) * (1.0 - 0.35 * i.uv.x) * (1.0 + d.tone * 0.12), n, V, L.direction, light, ambient, open);
                return half4(Haze(col, i.positionWS), 1);
            }
            ENDHLSL
        }
    }
}
