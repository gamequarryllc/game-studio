// Soft alpha-blended particles for Life.cs (chimney smoke, drifting wool motes). Our own and
// in Resources, so a build always ships it: URP's Particles/Unlit, which only code asks for,
// is stripped, and its transparent variant with it. Texture times vertex colour times
// _BaseColor, warmer on the side toward the sun, in the same haze as everything else.
// Motes fade out above the horizon (_OffSky): against the blue, bright specks read as stars.
Shader "ShearSize/LifeParticle"
{
    Properties
    {
        _BaseMap ("Texture", 2D) = "white" {}
        [HDR] _BaseColor ("Colour", Color) = (1, 1, 1, 1)
        _OffSky ("Fades above the horizon", Float) = 0
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Transparent" "Queue" = "Transparent" "IgnoreProjector" = "True" }
        Blend SrcAlpha OneMinusSrcAlpha
        ZWrite Off
        Cull Off
        Pass
        {
            Name "Unlit"
            Tags { "LightMode" = "UniversalForward" }
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "FleeceNoise.hlsl"

            TEXTURE2D(_BaseMap); SAMPLER(sampler_BaseMap);
            CBUFFER_START(UnityPerMaterial)
                float4 _BaseMap_ST;
                half4 _BaseColor;
                float _OffSky;
            CBUFFER_END

            struct Attributes { float4 positionOS : POSITION; half4 color : COLOR; float2 uv : TEXCOORD0; };
            struct Varyings { float4 positionCS : SV_POSITION; half4 color : COLOR; float2 uv : TEXCOORD0; float3 positionWS : TEXCOORD1; };

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.color = v.color * _BaseColor;
                float up = normalize(o.positionWS - _WorldSpaceCameraPos).y;
                o.color.a *= 1.0 - _OffSky * smoothstep(-0.04, 0.02, up);
                o.uv = TRANSFORM_TEX(v.uv, _BaseMap);
                return o;
            }

            half4 frag(Varyings i) : SV_Target
            {
                half4 c = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, i.uv) * i.color;
                // Lit through when the sun is behind it.
                float back = saturate(dot(normalize(i.positionWS - _WorldSpaceCameraPos), _SkySunDir));
                c.rgb *= lerp(float3(0.92, 0.95, 1.02), float3(1.35, 1.12, 0.86), back * back);
                c.rgb = Haze(c.rgb, i.positionWS);
                return c;
            }
            ENDHLSL
        }
    }
}
