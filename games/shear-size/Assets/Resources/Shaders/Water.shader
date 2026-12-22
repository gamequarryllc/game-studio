// The brook and the pond (World/Waters.cs): peaty water, clear at the edge and brown in the
// middle, with the evening sky in its ripples. The sky is worked out, not reflected: cheap.
Shader "ShearSize/Water"
{
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Transparent" "Queue" = "Transparent-20" }
        Blend SrcAlpha OneMinusSrcAlpha
        ZWrite Off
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
            TEXTURE2D(_LandMap);
            float4 _GroundMaskRect;

            struct Attributes { float4 positionOS : POSITION; float3 uv : TEXCOORD0; };
            struct Varyings { float4 positionCS : SV_POSITION; float3 positionWS : TEXCOORD0; float3 uv : TEXCOORD1; };

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.uv = v.uv;
                return o;
            }

            float3 SkyAt(float3 d)
            {
                float up = saturate(d.y);
                float3 col = lerp(float3(0.74, 0.82, 0.86), float3(0.13, 0.31, 0.68), 1.0 - exp(-up * 3.6)); // as in Sky.shader
                return lerp(col, HazeColor(d), exp(-up * 6.0) * 0.7);
            }

            float Ripple(float2 p, float t) { return FleeceNoise3(float3(p, t)) + 0.5 * FleeceNoise3(float3(p * 2.3 + 7.0, t * 1.4)); }

            half4 frag(Varyings i) : SV_Target
            {
                float3 p = i.positionWS;
                float2 m = (p.xz - _GroundMaskRect.xy) * _GroundMaskRect.zw;
                float bed = (all(m > 0) && all(m < 1)) ? SAMPLE_TEXTURE2D_LOD(_LandMap, sampler_LinearClamp, m, 0).r : p.y - 0.8 + abs(i.uv.x) * 0.2;
                float depth = max(p.y - bed, 0.0), dist = distance(p, _WorldSpaceCameraPos);

                // The brook's ripples are drawn out along it and run down it; the pond's only shiver.
                float run = i.uv.z, t = _Time.y;
                float2 q = lerp(i.uv.xy * 1.6, float2(i.uv.x * 2.2, i.uv.y * 0.75 - t * 0.55), run);
                // Slack and glassy in places, broken in others, and never in straight combed lines.
                float lie = FleeceNoise3(float3(p.xz * 0.16, 2.0)) , swirl = FleeceNoise3(float3(p.xz * 0.55, t * 0.05));
                q += run * float2(swirl * 1.5, lie * 2.0);
                float e = 0.12, here = Ripple(q, t * 0.35);
                float2 slope = float2(Ripple(q + float2(e, 0), t * 0.35) - here, Ripple(q + float2(0, e), t * 0.35) - here) / e;
                slope *= lerp(0.05, lerp(0.04, 0.17, smoothstep(0.3, 0.75, lie)), run) / (1.0 + dist * 0.03);
                // Small quick wavelets across the long ones, close by.
                float2 w = p.xz * 2.3 + float2(0.0, t * 0.9); float w0 = FleeceNoise3(float3(w, t * 0.5));
                slope += run * 0.5 * smoothstep(0.2, 0.7, lie) / (1.0 + dist * 0.09) * float2(FleeceNoise3(float3(w + float2(0.15, 0), t * 0.5)) - w0, FleeceNoise3(float3(w + float2(0, 0.15), t * 0.5)) - w0);
                float3 n = normalize(float3(-slope.x, 1.0, -slope.y));

                float3 V = normalize(_WorldSpaceCameraPos - p);
                Light L = GetMainLight(TransformWorldToShadowCoord(p));
                float sun = L.shadowAttenuation * CloudShadow(p);
                float fresnel = 0.05 + 0.95 * pow(1.0 - saturate(dot(n, V)), 3.6); // a little more sky than nature gives: it reads as water from afar
                float3 r = reflect(-V, n); r.y = abs(r.y);
                float3 water = float3(0.022, 0.042, 0.030) * (L.color * sun * 0.5 + SampleSH(float3(0, 1, 0)));
                float glint = pow(saturate(dot(r, L.direction)), 180.0) * 3.0 + pow(saturate(dot(r, L.direction)), 24.0) * 0.12;
                float3 col = lerp(water, SkyAt(r), fresnel) + L.color * sun * glint;
                // Broken water where it is shallow and running.
                float froth = run * smoothstep(0.42, 0.04, depth) * smoothstep(0.74, 1.05, here + 0.25 * (lie - 0.5));
                col = lerp(col, float3(0.75, 0.78, 0.74) * (L.color * sun * 0.4 + SampleSH(float3(0, 1, 0))), froth * 0.7);
                float alpha = saturate(max(1.0 - exp(-depth * 4.2), fresnel)) * smoothstep(0.0, 0.05, depth);
                return half4(Haze(col, p), max(alpha, froth * 0.7 * step(0.02, depth)));
            }
            ENDHLSL
        }
    }
}
