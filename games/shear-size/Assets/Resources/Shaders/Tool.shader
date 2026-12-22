// The tool in hand (tools/blender/tools.py). Vertex colour: R steel, G black rubber or
// plastic, B brass; G and B together are red paint (enamel over metal, with a clear
// coat). A marks a ground cutting edge on steel, which is polished brighter.
// Steel is metallic and mirrors the sky, with fine brushing along the blade.
Shader "ShearSize/Tool"
{
    Properties
    {
        _Wear ("Wear", Float) = 0.3
        _Paint ("Paint", Color) = (0.761, 0.231, 0.180, 1)   // #C23B2E
        _Coat ("Paint clear coat", Range(0, 1)) = 0.6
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
                float _Wear;
                float4 _Paint;
                float _Coat;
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

            // The evening sun and exposure lift colours by over a stop: full-strength red came out coral.
            #define PAINT_EXPOSURE 0.42

            half4 frag(Varyings i) : SV_Target
            {
                // Paint is where the plastic and brass masks overlap, so models that use only
                // one of the two per vertex look exactly as they did.
                float paint = min(i.color.g, i.color.b);
                float steel = i.color.r, plastic = i.color.g - paint, brass = i.color.b - paint, edge = i.color.a;
                float3 n = normalize(i.normalWS);
                float3 V = normalize(GetWorldSpaceViewDir(i.positionWS));
                // Brushing along the blade (object z), a few hundred lines per 10 cm.
                float brush = FleeceNoise3(i.positionOS * float3(900.0, 900.0, 18.0));
                float3 base = steel * float3(0.62, 0.63, 0.65) + plastic * float3(0.025, 0.025, 0.028) + brass * float3(0.78, 0.58, 0.28) + paint * _Paint.rgb * PAINT_EXPOSURE;
                float metal = saturate(steel + brass);
                float rough = lerp(lerp(0.62, 0.45, paint), lerp(0.32, 0.18, edge), metal) + (brush - 0.5) * 0.12 * metal + _Wear * 0.1;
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
                float3 col = diffuse + min(spec, 6.0) + env * lerp(0.6, 1.7, metal); // steel lifted so blades stand out from the grass

                // Clear coat over the paint: a second, tight dielectric lobe and a faint sky mirror.
                float coat = paint * _Coat;
                if (coat > 0.001)
                {
                    const float ca2 = 0.0006; // roughness 0.155
                    float cd = dot(n, H) * dot(n, H) * (ca2 - 1.0) + 1.0;
                    float cD = ca2 / (3.14159 * cd * cd + 1e-5);
                    float cF = 0.04 + 0.96 * pow(1.0 - saturate(dot(n, V)), 5.0);
                    float3 cEnv = GlossyEnvironmentReflection(reflect(-V, n), 0.155, 1.0);
                    cEnv = lerp(dot(cEnv, float3(0.3, 0.59, 0.11)) * float3(0.95, 0.93, 0.88), cEnv, 0.35);
                    col += coat * cF * (min(cD * 0.25 * ndl, 4.0) * L.color + cEnv);
                }
                return half4(col, 1);
            }
            ENDHLSL
        }
    }
}
