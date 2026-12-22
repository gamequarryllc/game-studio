// The grass the sleeping head has pressed down: tufts bent outward round the chin, always drawn, so the
// face never meets the meadow on a ruled line (the meadow's own cards stop 40 m from the
// camera). Same texture and greens as Grass.shader; dark at the root, where head and ground touch.
// uv: x across the card, y up it, zw the tuft's root. Mesh: World/HeadGround.cs.
Shader "ShearSize/ChinGrass"
{
    Properties { }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "TransparentCutout" "Queue" = "AlphaTest" }
        Cull Off
        AlphaToMask On

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE _MAIN_LIGHT_SHADOWS_SCREEN
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            #include "FleeceNoise.hlsl"
            #include "Pasture.hlsl"
            TEXTURE2D(_GrassPlants); SAMPLER(sampler_GrassPlants);
            float4 _BladeRoot, _BladeTip;

            struct Attributes { float4 positionOS : POSITION; float4 uv : TEXCOORD0; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float2 uv : TEXCOORD0;
                float3 root : TEXCOORD1;
                float3 tip : TEXCOORD2;
                float4 air : TEXCOORD3;
            };

            Varyings vert(Attributes v)
            {
                Varyings o;
                float3 wp = TransformObjectToWorld(v.positionOS.xyz), root = float3(v.uv.z, 0.0, v.uv.w);
                float r = frac(sin(dot(root.xz, float2(127.1, 311.7))) * 43758.5453);
                float sway = sin(_Time.y * 2.4 + root.x * 0.9 + root.z * 0.6) * 0.05 * v.uv.y * v.uv.y;
                wp.xz += float2(sway, sway * 0.6);
                o.positionCS = TransformWorldToHClip(wp);
                o.uv = float2((floor(r * 3.999) + v.uv.x) * 0.25, v.uv.y * 0.5);
                float4 grows = PastureMixLod0(root.xz);
                Light L = GetMainLight(TransformWorldToShadowCoord(wp + float3(0, 0.05, 0)));
                float3 sun = L.color * L.shadowAttenuation * CloudShadow(root) * (0.55 + 0.45 * saturate(L.direction.y)), sky = SampleSH(float3(0, 1, 0));
                float even = lerp(0.8, 1.15, frac(r * 13.0));
                o.root = PastureTint(GrassGround(_BladeRoot.rgb, _BladeTip.rgb), grows) * even * (sun * 0.10 + sky * 0.16);
                o.tip = PastureTint(_BladeTip.rgb, grows) * even * (sun * 0.40 + sky * 0.48);
                o.air = HazeAt(wp);
                return o;
            }

            half4 frag(Varyings i) : SV_Target
            {
                float4 plant = SAMPLE_TEXTURE2D(_GrassPlants, sampler_GrassPlants, i.uv);
                float2 px = fwidth(i.uv) * float2(1024, 512);
                float mip = max(0.0, 0.5 * log2(max(dot(px, px) * 0.5, 1e-6)));
                float a = plant.a * (1.0 + min(mip, 5.0) * 0.20);
                float alpha = saturate((a - 0.5) / max(fwidth(a), 0.02) + 0.5);
                clip(alpha - 0.05);
                float3 col = lerp(i.root, i.tip, smoothstep(0.05, 0.95, plant.r)) * lerp(0.45, 1.2, plant.g) * lerp(0.62, 1.0, plant.r);
                return half4(lerp(col, i.air.rgb, i.air.a), alpha);
            }
            ENDHLSL
        }
    }
}
