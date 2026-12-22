// Draws the meadow's plants into one texture, once, when the world is built (WorldBuilder):
// 4 x 2 cells of 256 px. Cells 0-3 tufts of 9-13 arching blades, 4 seed heads, 5 clover,
// 6 buttercups, 7 daisies. R how far along its blade, G light and shade, B flower, A outline
// (0.5 is the edge, so it stays sharp close up).
Shader "Hidden/ShearSize/GrassBake"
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

            float H(float a, float b) { return frac(sin(a * 127.1 + b * 311.7 + 0.7) * 43758.5453); }

            // best: signed distance, and the look of whatever is there. Later things lie in front.
            void Put(inout float best, inout float3 look, float d, float3 l)
            {
                if (d < 0.0 || d < best) { best = d < 0.0 ? d : min(best, d); look = l; }
            }

            // A blade or stalk from x, leaning a0 and curving over by bend (radians). Returns its tip.
            float2 Blade(float2 p, float x, float len, float a0, float bend, float width, float tone, inout float best, inout float3 look)
            {
                const int N = 20;
                float2 q = float2(x, -0.01);
                float d = 9.0, along = 0.0, side = 0.0;
                for (int k = 0; k < N; k++)
                {
                    float t = (k + 0.5) / N, a = a0 + bend * t * t;
                    float2 dir = float2(sin(a), cos(a)), e = p - q;
                    float s = clamp(dot(e, dir), 0.0, len / N), u = (k + s * N / len) / N;
                    float w = width * (0.75 + 0.6 * u) * saturate((1.0 - u * u * u) * 1.05);
                    float2 off = e - dir * s;
                    float dd = length(off) - w;
                    if (dd < d) { d = dd; along = u; side = dot(off, float2(dir.y, -dir.x)) / max(w, 1e-4); }
                    q += dir * len / N;
                }
                // Blades fold along the middle: one half catches the light.
                Put(best, look, d, float3(along, tone * (side > 0.0 ? 1.0 : 0.80) * (abs(side) < 0.12 ? 0.86 : 1.0), 0));
                return q;
            }

            void Tuft(float2 p, float seed, int n, float tall, inout float best, inout float3 look)
            {
                for (int i = 0; i < n; i++)
                {
                    float f = (i + 0.5) / n - 0.5, r = H(i, seed), s = H(i + 9.0, seed);
                    float lean = f * 0.9 + (r - 0.5) * 0.35;
                    float bend = (lean > 0.0 ? 1.0 : -1.0) * lerp(0.25, 1.9, s * s);
                    Blade(p, 0.5 + f * 0.50 + (s - 0.5) * 0.08, tall * lerp(0.55, 0.98, H(i + 5.0, seed)), lean * 0.6, bend,
                          lerp(0.0085, 0.0155, r), lerp(0.55, 1.0, H(i + 13.0, seed)), best, look);
                }
            }

            float4 frag(Varyings i) : SV_Target
            {
                float2 c = i.uv * float2(4, 2);
                float cell = floor(c.x) + 4.0 * floor(c.y);
                float2 p = frac(c);
                float best = 9.0; float3 look = 0;
                if (cell < 4.0) Tuft(p, cell * 17.0 + 3.0, 9 + (int)fmod(cell * 3.0, 5.0), 1.0, best, look);
                else if (cell < 5.0)
                {
                    Tuft(p, 90.0, 7, 0.6, best, look);
                    for (int k = 0; k < 3; k++)
                    {
                        float r = H(k, 77.0), a0 = (k - 1) * 0.16 + (r - 0.5) * 0.1, bend = (k - 1) * 0.35 + (r - 0.5) * 0.4, len = lerp(0.78, 0.96, H(k, 55.0));
                        float2 tip = Blade(p, 0.5 + (k - 1) * 0.10, len, a0, bend, 0.0065, 0.9, best, look);
                        float a = a0 + bend * 0.85;                       // the ear lies along the top of the stalk
                        float2 dir = float2(sin(a), cos(a)), e = p - tip + dir * 0.19;
                        float s = dot(e, dir) / 0.21, x = abs(dot(e, float2(dir.y, -dir.x)));
                        float w = 0.026 * sqrt(saturate(sin(saturate(s) * 3.14159))) * (0.72 + 0.28 * sin(s * 44.0 + x * 160.0));
                        Put(best, look, max(x - w, max(-s, s - 1.0) * 0.21), float3(1, 0.70 + 0.30 * sin(s * 44.0 + x * 160.0), 1));
                    }
                }
                else if (cell < 6.0)
                {
                    for (int k = 0; k < 13; k++)
                    {
                        float r = H(k, 31.0), s = H(k, 43.0), f = (k + 0.5) / 13.0 - 0.5;
                        float2 tip = Blade(p, 0.5 + f * 0.45, lerp(0.35, 0.80, s), f * 0.9, f * 0.5, 0.006, 0.7, best, look);
                        for (int l = 0; l < 3; l++)
                        {
                            float a = l * 2.0944 + r * 2.0;
                            float2 o = (p - tip - 0.034 * float2(cos(a), sin(a) * 0.8)) * float2(1.0, 1.2);
                            float d = length(o) - 0.036;
                            float pale = smoothstep(0.012, 0.0, abs(length(p - tip) - 0.040));   // the pale crescent
                            Put(best, look, d, float3(0.75, lerp(0.62, 0.95, r) * (0.8 + 0.2 * l * 0.5) + 0.25 * pale, 0));
                        }
                    }
                    for (int j = 0; j < 2; j++)
                    {
                        float2 tip = Blade(p, 0.42 + 0.16 * j, 0.80 + 0.08 * j, (j - 0.5) * 0.3, 0.1, 0.006, 0.8, best, look);
                        float2 o = p - tip; float a = atan2(o.y, o.x);
                        Put(best, look, length(o) - 0.036 - 0.005 * sin(a * 13.0), float3(1, 0.70 + 0.3 * saturate(0.5 + o.y * 9.0) * (0.85 + 0.15 * sin(a * 13.0)), 1));
                    }
                }
                else
                {
                    bool daisy = cell > 6.5;
                    Tuft(p, 120.0 + cell, 8, 0.8, best, look);
                    for (int k = 0; k < 2; k++)
                    {
                        float2 tip = Blade(p, 0.42 + 0.16 * k, 0.74 + 0.12 * k, (k - 0.5) * 0.5, (k - 0.5) * 0.5, 0.006, 0.8, best, look);
                        float2 o = (p - tip) * float2(1.0, 1.5); float a = atan2(o.y, o.x), len = length(o);
                        float d = len - (daisy ? 0.036 + 0.006 * cos(a * 12.0) : 0.030 + 0.004 * cos(a * 5.0));
                        Put(best, look, d, float3(1, 0.80 + 0.2 * smoothstep(0.0, 0.06, len), daisy && len < 0.013 ? 0.5 : 1.0));
                    }
                }
                // Nothing may touch its neighbour's cell.
                float edge = max(abs(p.x - 0.5) - 0.475, p.y - 0.975);
                return float4(look, saturate(0.5 - max(best, edge) / 0.05));
            }
            ENDHLSL
        }
    }
}
