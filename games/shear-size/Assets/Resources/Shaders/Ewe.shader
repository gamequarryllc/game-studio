// The ordinary ewes grazing round the giant (World/Life.cs). Vertex colour is the albedo
// (sRGB); A tells wool (0.95) from the bare face, legs and hooves (tools/blender/flocksheep.py).
// The wool wears the giant's own locks, small, pinned to the ewe so they move with her.
Shader "ShearSize/Ewe"
{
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
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE _MAIN_LIGHT_SHADOWS_SCREEN
            #pragma multi_compile_fragment _ _SHADOWS_SOFT _SHADOWS_SOFT_LOW _SHADOWS_SOFT_MEDIUM _SHADOWS_SOFT_HIGH
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            #include "FleeceNoise.hlsl"
            #include "Fleece.hlsl"

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float4 color : COLOR; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                float3 positionOS : TEXCOORD2;
                float3 normalOS : TEXCOORD3;
                float4 color : TEXCOORD4;
            };

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionOS = v.positionOS.xyz; o.normalOS = v.normalOS; o.color = v.color;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                return o;
            }

            half4 frag(Varyings i) : SV_Target
            {
                float3 p = i.positionWS, q = i.positionOS;
                float3 n = normalize(i.normalWS), V = normalize(GetWorldSpaceViewDir(p));
                float wool = smoothstep(0.86, 0.93, i.color.a);
                float3 albedo = pow(saturate(i.color.rgb), 2.2);
                FleeceDetail d = FleeceSample(q, ddx(q), ddy(q), FleeceWeights(normalize(i.normalOS)), 0.85);
                float3 slope = TransformObjectToWorldDir(d.slope, false);
                slope -= n * dot(slope, n);
                n = normalize(n - slope * 0.45 * wool);
                Light L = GetMainLight(TransformWorldToShadowCoord(p));
                float3 light = L.color * L.shadowAttenuation * CloudShadow(p);
                float3 ambient = SampleSH(n) * float3(1.04, 1.0, 0.92);
                float under = lerp(0.45, 1.0, smoothstep(-0.9, 0.35, i.normalOS.y));     // the belly sees only grass
                float open = lerp(0.42, 1.05, smoothstep(0.15, 0.85, d.height)) * under;
                float3 fleece = FleeceLit(albedo * (1.0 + d.tone * 0.15), n, V, L.direction, light, ambient, open);
                // Face and legs: short dark hair with a dull sheen.
                float ndl = saturate(dot(n, L.direction));
                float hair = lerp(0.75, 1.25, FleeceNoise3(q * float3(90.0, 30.0, 90.0)));
                float gloss = pow(saturate(dot(n, normalize(L.direction + V))), lerp(60.0, 8.0, i.color.a)) * lerp(0.25, 0.015, i.color.a);
                float3 skin = albedo * hair * (light * ndl + ambient) + light * gloss;
                return half4(Haze(lerp(skin, fleece, wool), p), 1);
            }
            ENDHLSL
        }
        UsePass "ShearSize/Prop/ShadowCaster"
    }
}
