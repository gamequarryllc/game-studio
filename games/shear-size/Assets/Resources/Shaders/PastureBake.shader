// Draws PastureMix (Pasture.hlsl) into a texture, once, when the world is built.
Shader "Hidden/ShearSize/PastureBake"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "FleeceNoise.hlsl"
            #include "Pasture.hlsl"
            struct Varyings { float4 positionCS : SV_POSITION; float2 uv : TEXCOORD0; };
            Varyings vert(float4 positionOS : POSITION, float2 uv : TEXCOORD0)
            {
                Varyings o;
                o.positionCS = TransformObjectToHClip(positionOS.xyz);
                o.uv = uv;
                return o;
            }
            float4 frag(Varyings i) : SV_Target { return PastureMixFresh(PASTURE_ORIGIN + i.uv * PASTURE_SIZE); }
            ENDHLSL
        }
    }
}
