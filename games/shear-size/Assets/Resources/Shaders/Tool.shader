// The tool in hand (tools/blender/tools.py). Vertex colour: R steel, G black handle
// plastic, B brass screw; A marks the ground cutting edge, which is polished brighter.
// Steel is metallic and mirrors the sky, with fine brushing along the blade.
Shader "ShearSize/Tool"
{
    Properties { _Wear ("Wear", Float) = 0.3 }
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
                float _Wear;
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
                float steel = i.color.r, plastic = i.color.g, brass = i.color.b, edge = i.color.a;
                float3 n = normalize(i.normalWS);
                float3 V = normalize(GetWorldSpaceViewDir(i.positionWS));
                // Brushing along the blade (object z), a few hundred lines per 10 cm.
                float brush = FleeceNoise3(i.positionOS * float3(900.0, 900.0, 18.0));
                float3 base = steel * float3(0.62, 0.63, 0.65) + plastic * float3(0.025, 0.025, 0.028) + brass * float3(0.78, 0.58, 0.28);
                float metal = saturate(steel + brass);
                float rough = lerp(0.62, lerp(0.32, 0.18, edge), metal) + (brush - 0.5) * 0.12 * metal + _Wear * 0.1;
                rough = saturate(rough);

                Light L = GetMainLight();
                float ndl = saturate(dot(n, L.direction));
                float3 H = normalize(L.direction + V);
                float a2 = max(0.002, rough * rough * rough * rough);
                float d = dot(n, H) * dot(n, H) * (a2 - 1.0) + 1.0;
                float D = a2 / (3.14159 * d * d + 1e-5);
                float3 F0 = lerp(float3(0.04, 0.04, 0.04), base, metal);
                float3 F = F0 + (1.0 - F0) * pow(1.0 - saturate(dot(n, V)), 5.0);
                float3 diffuse = base * (1.0 - metal) * (L.color * ndl + SampleSH(n));
                float3 spec = D * F * 0.25 * L.color * ndl;
                float3 env = GlossyEnvironmentReflection(reflect(-V, n), rough, 1.0);
                // Held low, steel mirrors meadow and wool as much as sky: keep the sky's blue in check.
                float envLum = dot(env, float3(0.3, 0.59, 0.11));
                env = lerp(envLum * float3(0.95, 0.93, 0.88), env, 0.35) * F;
                float3 col = diffuse + min(spec, 6.0) + env * lerp(0.6, 1.0, metal);
                return half4(col, 1);
            }
            ENDHLSL
        }
    }
}
