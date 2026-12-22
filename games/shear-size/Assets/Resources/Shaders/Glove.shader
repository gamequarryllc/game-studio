// The gloved hand that holds the hand tools (tools/blender/hand.py). Vertex colour is the
// glove's own colour, stored sRGB: worn tan leather, darker seams, the canvas cuff and the
// sleeve. Alpha is how much the surface shines: 1 on leather, 0 on cloth.
// One light, one dull highlight and no reflection probe: cheap on a phone.
Shader "ShearSize/Glove"
{
    Properties
    {
        _Exposure ("Exposure", Range(0, 1)) = 0.5
        _Sheen ("Leather sheen", Range(0, 1)) = 0.14
        _Grain ("Grain", Range(0, 1)) = 0.2
        _Relief ("Grain relief", Range(0, 2)) = 0.5
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry" }
        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            CBUFFER_START(UnityPerMaterial)
                float _Exposure;
                float _Sheen;
                float _Grain;
                float _Relief;
            CBUFFER_END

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
                float3 n = normalize(i.normalWS);
                // Pebbled leather, or the weave of the sleeve: the grain tilts the surface.
                float3 q = i.positionOS * 760.0;
                float g0 = FleeceNoise3(q);
                float3 slope = float3(FleeceNoise3(q + float3(0.6, 0, 0)), FleeceNoise3(q + float3(0, 0.6, 0)), FleeceNoise3(q + float3(0, 0, 0.6))) - g0;
                float near = saturate(1.0 - fwidth(q.x + q.y + q.z) * 0.35);   // gone before it can shimmer
                n = normalize(n - TransformObjectToWorldDir(slope, false) * _Relief * near);
                float3 V = normalize(GetWorldSpaceViewDir(i.positionWS));
                // Squaring is a cheap sRGB decode. The evening sun and exposure lift colours by
                // over a stop (see Tool.shader), so the leather is held back to stay tan.
                float3 albedo = i.color.rgb * i.color.rgb * _Exposure;
                float grain = lerp(0.4, g0, near);
                albedo *= 1.0 - _Grain * (grain - 0.4);

                Light L = GetMainLight();
                float ndl = saturate(dot(n, L.direction));
                float3 col = albedo * (L.color * ndl + SampleSH(n));
                // A broad, dull highlight on the leather only.
                float3 H = normalize(L.direction + V);
                float sheen = _Sheen * i.color.a * (0.6 + 0.8 * grain);
                col += L.color * ndl * sheen * pow(saturate(dot(n, H)), 18.0);
                return half4(col, 1);
            }
            ENDHLSL
        }
    }
}
