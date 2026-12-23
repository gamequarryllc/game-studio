// Works out, once for each cell of the fine wool grid and only when wool near it changes, what every layer
// of the wool would else look up again at every point: how it slopes (RG), how deep it lies among its
// neighbours (B) and whether there is a cut right beside it (A). See WoolForm.cs and Displace in Wool.shader.
Shader "Hidden/ShearSize/WoolForm"
{
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" }
        Pass
        {
            Cull Off ZWrite Off ZTest Always
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.core/ShaderLibrary/Common.hlsl"

            TEXTURE2D(_WoolFormCur); TEXTURE2D(_WoolFormOrig); SAMPLER(sampler_LinearRepeat);
            float4 _WoolFormSize; // cells per side, 1 / that, metres per cell, 1 / metres of the whole
            #define MAX_H 48.0

            float4 vert(float4 at : POSITION) : SV_POSITION
            {
                float2 c = at.xy * 2.0 - 1.0;
                #if UNITY_UV_STARTS_AT_TOP
                    c.y = -c.y;
                #endif
                return float4(c, 0.5, 1.0);
            }

            float Cur(float2 uv) { return SAMPLE_TEXTURE2D_LOD(_WoolFormCur, sampler_LinearRepeat, uv, 0).r * MAX_H; }
            float Orig(float2 uv) { return SAMPLE_TEXTURE2D_LOD(_WoolFormOrig, sampler_LinearRepeat, uv, 0).r * MAX_H; }

            float4 frag(float4 pos : SV_POSITION) : SV_Target
            {
                float2 uv = floor(pos.xy) * _WoolFormSize.y + 0.5 * _WoolFormSize.y;
                float cell = _WoolFormSize.y, m = _WoolFormSize.w;
                float2 slope = float2(Cur(uv + float2(cell, 0)) - Cur(uv - float2(cell, 0)), Cur(uv + float2(0, cell)) - Cur(uv - float2(0, cell))) / (2.0 * _WoolFormSize.z);
                float beside = 0.0, sum = 0.0;
                for (int k = 0; k < 4; k++)
                {
                    float2 o = (k & 1 ? 0.11 : -0.11) * (k & 2 ? float2(1, 0.4) : float2(-0.4, 1)) * m;
                    beside = max(beside, smoothstep(0.02, 0.07, Orig(uv + o) - Cur(uv + o)));
                    float2 way = (k & 1 ? m : -m) * (k & 2 ? float2(1, 0) : float2(0, 1));
                    sum += Cur(uv + way * 0.09) + Cur(uv + way * 0.30);
                }
                return float4(slope, sum / 8.0 - Cur(uv), beside);
            }
            ENDHLSL
        }
    }
}
