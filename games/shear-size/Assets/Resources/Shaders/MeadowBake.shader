// Draws the lie of the meadow into one tiling texture, once, when the world is built (WorldBuilder):
// RG the slope of the grass over its tussocks (0.5 is level), B how high it stands there, A a slow
// drift of tone. Meadow.shader reads it at several sizes instead of working out noise per pixel, and
// the mips smooth it with distance, so the far meadow has clumps and swathes but never speckle.
Shader "Hidden/ShearSize/MeadowBake"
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
            struct Varyings { float4 positionCS : SV_POSITION; float2 uv : TEXCOORD0; };
            Varyings vert(float4 positionOS : POSITION, float2 uv : TEXCOORD0)
            {
                Varyings o;
                o.positionCS = TransformObjectToHClip(positionOS.xyz);
                o.uv = uv;
                return o;
            }

            float2 H2(float2 p, float n, float seed)
            {
                p = p - n * floor(p / n); // wraps every n cells
                float3 q = frac((p.xyx + seed) * float3(0.1031, 0.1030, 0.0973));
                q += dot(q, q.yzx + 33.33);
                return frac((q.xx + q.yz) * q.zy);
            }

            float Tone(float2 uv, float n, float seed)
            {
                float2 x = uv * n, i = floor(x), f = frac(x);
                f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
                return lerp(lerp(H2(i, n, seed).x, H2(i + float2(1, 0), n, seed).x, f.x),
                            lerp(H2(i + float2(0, 1), n, seed).x, H2(i + float2(1, 1), n, seed).x, f.x), f.y);
            }

            // Rounded tufts of all sizes, n to a side.
            float Tufts(float2 uv, float n, float seed)
            {
                float2 x = uv * n, i = floor(x), f = frac(x);
                float h = 0.0;
                for (int b = -1; b <= 1; b++) for (int a = -1; a <= 1; a++)
                {
                    float2 c = float2(a, b), r = H2(i + c, n, seed), s = H2(i + c, n, seed + 71.0);
                    float2 d = c + r - f;
                    float size = lerp(0.35, 0.95, s.x);
                    float k = saturate(1.0 - dot(d, d) / (size * size));
                    h = max(h, k * k * (3.0 - 2.0 * k) * lerp(0.4, 1.0, s.y));
                }
                return h;
            }

            float Height(float2 uv) { return Tufts(uv, 23.0, 3.0) * 0.62 + Tufts(uv, 51.0, 9.0) * 0.38; }

            float4 frag(Varyings i) : SV_Target
            {
                const float e = 1.0 / 512.0;
                float h = Height(i.uv);
                float2 g = float2(Height(i.uv + float2(e, 0)) - Height(i.uv - float2(e, 0)), Height(i.uv + float2(0, e)) - Height(i.uv - float2(0, e)));
                float tone = Tone(i.uv, 4.0, 1.0) * 0.46 + Tone(i.uv, 9.0, 5.0) * 0.30 + Tone(i.uv, 19.0, 13.0) * 0.16 + Tone(i.uv, 41.0, 21.0) * 0.08;
                return float4(saturate(0.5 + g * 1.6), h, saturate(0.5 + (tone - 0.5) * 1.9));
            }
            ENDHLSL
        }
    }
}
