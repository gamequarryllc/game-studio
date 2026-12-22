// The ordinary ewes grazing round the giant (World/Flock.cs). Vertex colour is the albedo
// (sRGB); A tells wool (0.95) from hair (0.7), hoof, nose and eye (tools/blender/flocksheep.py).
// The wool wears the giant's own locks, small, pinned to the standing ewe (uv0) so they bend with
// her. Close by, two thin shells of loose wool stand off the fleece, so its outline is wool too.
// uv0 = standing position and how much sky the vertex sees; uv1 = standing normal.
Shader "ShearSize/Ewe"
{
    Properties { _Tone ("Greyer or creamier", Range(-1, 1)) = 0 }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        CBUFFER_START(UnityPerMaterial)
            float _Tone;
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
            #include "Ewe.hlsl"
            Varyings vert(Attributes v) { return Grow(v, 0.0); }
            half4 frag(Varyings i) : SV_Target { return Shade(i, 0.0); }
            ENDHLSL
        }
        Pass
        {
            Name "LooseWool"
            Tags { "LightMode" = "UniversalForwardOnly" }
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE _MAIN_LIGHT_SHADOWS_SCREEN
            #include "Ewe.hlsl"
            Varyings vert(Attributes v) { return Grow(v, 0.5); }
            half4 frag(Varyings i) : SV_Target { return Shade(i, 0.5); }
            ENDHLSL
        }
        Pass
        {
            Name "LooseTips"
            Tags { "LightMode" = "SRPDefaultUnlit" }
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE _MAIN_LIGHT_SHADOWS_SCREEN
            #include "Ewe.hlsl"
            Varyings vert(Attributes v) { return Grow(v, 1.0); }
            half4 frag(Varyings i) : SV_Target { return Shade(i, 1.0); }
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
