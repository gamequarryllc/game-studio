// A bright late-afternoon sky: blue overhead, pale at the horizon, a warm glow round
// the sun (which sits where the scene's light comes from) and a few sunlit fair-weather
// clouds. No texture, so every build has the same sky and nothing is downloaded.
Shader "ShearSize/Sky"
{
    Properties { _Exposure ("Exposure", Float) = 1 }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "Queue" = "Background" "RenderType" = "Background" "PreviewType" = "Skybox" }
        Cull Off ZWrite Off

        Pass
        {
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "FleeceNoise.hlsl"
            CBUFFER_START(UnityPerMaterial)
                float _Exposure;
            CBUFFER_END

            struct Varyings { float4 positionCS : SV_POSITION; float3 dir : TEXCOORD0; };
            Varyings vert(float4 positionOS : POSITION)
            {
                Varyings o;
                o.positionCS = TransformObjectToHClip(positionOS.xyz);
                o.dir = positionOS.xyz;
                return o;
            }

            float Billows(float2 p)
            {
                float a = 0.5, sum = 0.0;
                for (int k = 0; k < 6; k++)
                {
                    sum += a * FleeceNoise3(float3(p, 3.0 + k * 7.0));
                    p = mul(float2x2(1.6, 1.2, -1.2, 1.6), p); a *= 0.5;
                }
                return sum;
            }

            half4 frag(Varyings i) : SV_Target
            {
                float3 d = normalize(i.dir), sun = normalize(_SkySunDir + float3(0, 1e-4, 0));
                float up = saturate(d.y), toSun = saturate(dot(d, sun));
                float3 col = lerp(float3(0.74, 0.82, 0.86), float3(0.13, 0.31, 0.68), 1.0 - exp(-up * 3.6));
                // Warm air low down, strongest on the sun's side.
                float low = exp(-up * 6.0), side = saturate(dot(normalize(d.xz + 1e-4), normalize(sun.xz + 1e-4)) * 0.5 + 0.5);
                col = lerp(col, float3(1.0, 0.76, 0.48), low * side * side * 0.7);
                // The glow takes the sky's place rather than adding to it: warm light on top of blue only makes white.
                col = lerp(col, float3(1.14, 0.84, 0.48), pow(toSun, 9.0) * 0.26 + pow(toSun, 60.0) * 0.36);
                float clear = 1.0; // of cloud, in front of the sun

                if (d.y > 0.01)
                {
                    float2 p = d.xz / (d.y + 0.16) * 1.5 + float2(_Time.y * 0.0015, 3.7);
                    float n = Billows(p);
                    float cover = smoothstep(0.52, 0.615, n) * smoothstep(0.02, 0.14, d.y);
                    if (cover > 0.0)
                    {
                        // Thinner cloud between here and the sun: this side is lit.
                        float lit = saturate(0.62 + (n - Billows(p + sun.xz * 0.12)) * 3.6);
                        float3 cloud = lerp(float3(0.56, 0.62, 0.72), float3(1.12, 1.03, 0.90), lit);
                        cloud += float3(1.0, 0.7, 0.4) * pow(toSun, 8.0) * 0.10;
                        col = lerp(col, cloud, cover * 0.88); clear = 1.0 - 0.8 * cover;
                    }
                }
                col = lerp(col, HazeColor(d), exp(-up * 11.0) * 0.9); // the haze layer seen edge-on
                col += float3(1.0, 0.80, 0.52) * (smoothstep(0.99950, 0.99996, toSun) * 1.8 + pow(toSun, 500.0) * 0.40) * clear;
                col = lerp(col, float3(0.17, 0.21, 0.10), smoothstep(0.0, -0.12, d.y)); // the meadow's bounce
                return half4(col * _Exposure, 1);
            }
            ENDHLSL
        }
    }
}
