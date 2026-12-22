// Meadow grass cards (World/Grass.cs): five blades cut out of each quad procedurally,
// dark at the root, sun-bleached at the tip, swaying in the wind, shaded by the
// baked ground mask so the grass by the sheep sits in its shadow.
Shader "ShearSize/Grass"
{
    Properties
    {
        _Root ("Root", Color) = (0.019, 0.042, 0.008, 1)
        _Tip ("Tip", Color) = (0.19, 0.30, 0.048, 1)
        _Dry ("Dry tip", Color) = (0.35, 0.31, 0.10, 1)
    }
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
            #pragma multi_compile_instancing
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE _MAIN_LIGHT_SHADOWS_SCREEN
            #pragma multi_compile_fog
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 _Root, _Tip, _Dry;
            CBUFFER_END
            TEXTURE2D(_GroundMask); SAMPLER(sampler_GroundMask);
            float4 _GroundMaskRect;

            struct Attributes { float4 positionOS : POSITION; float2 uv : TEXCOORD0; UNITY_VERTEX_INPUT_INSTANCE_ID };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float2 uv : TEXCOORD1;
                float3 tint : TEXCOORD2;
                float fogFactor : TEXCOORD3;
                float4 grows : TEXCOORD4;
            };

            #include "FleeceNoise.hlsl"
            #include "Pasture.hlsl"

            float Hash(float2 p) { return frac(sin(dot(p, float2(127.1, 311.7))) * 43758.5453); }

            Varyings vert(Attributes v)
            {
                UNITY_SETUP_INSTANCE_ID(v);
                Varyings o;
                float3 root = TransformObjectToWorld(float3(0, 0, 0));
                float3 wp = TransformObjectToWorld(v.positionOS.xyz);
                float h = v.uv.y;
                float t = _Time.y;
                float gust = sin(t * 1.3 + root.x * 0.11 + root.z * 0.07) * 0.5 + 0.5;
                float sway = sin(t * 2.4 + root.x * 0.9 + root.z * 0.6) * (0.03 + 0.06 * gust);
                wp.xz += float2(sway, sway * 0.6) * h * h;
                o.positionWS = wp;
                o.positionCS = TransformWorldToHClip(wp);
                o.uv = v.uv;
                float r = Hash(root.xz);
                o.tint = float3(r, Hash(root.zx + 3.1), 0);
                o.grows = PastureMix(root.xz);
                o.fogFactor = ComputeFogFactor(o.positionCS.z);
                return o;
            }

            half4 frag(Varyings i, bool front : SV_IsFrontFace) : SV_Target
            {
                // Nine thin blades per card, each tapering to a point and leaning a little.
                float x = i.uv.x * 9.0;
                float id = floor(x);
                float local = frac(x) - 0.5;
                float lean = (Hash(float2(id, i.tint.x * 17.0)) - 0.5) * 0.7;
                float hgt = lerp(0.55, 1.0, Hash(float2(id + 4.0, i.tint.y * 13.0)));
                float y = i.uv.y / hgt;
                // Narrow blades that curve over near the tip (real grass is not a fan of spikes).
                float width = 0.14 * pow(saturate(1.0 - y), 0.45);
                float d = abs(local - lean * y * y);
                float alpha = saturate((width - d) / max(fwidth(d), 1e-4) + 0.5) * step(y, 1.0);
                // In a flower patch some blades carry a flower at the tip: buttercup, daisy or clover.
                float pick = Hash(float2(id + 21.0, i.tint.x * 23.0 + i.tint.y * 5.0));
                float3 petal = pick < 0.5 ? float3(0.75, 0.52, 0.02) : pick < 0.8 ? float3(0.72, 0.72, 0.64) : float3(0.42, 0.20, 0.34);
                float odds = pick < 0.5 ? i.grows.y : pick < 0.8 ? i.grows.z : i.grows.x;
                float has = step(frac(pick * 57.0), odds * 0.16) * step(0.35, i.tint.y);
                float2 away = float2((local - lean * 0.85) * 1.0, (y - 0.90) * 2.4);
                float bloom = has * step(dot(away, away), 0.035) * step(y, 0.985);
                alpha = max(alpha, bloom);
                // Thin out with distance so the edge of the grass field never shows (28-40 m).
                float camDist = distance(i.positionWS, _WorldSpaceCameraPos);
                float keep = saturate((40.0 - camDist) / 12.0);
                float dither = Hash(floor(i.positionCS.xy));
                clip(min(alpha - 0.02, keep - dither));

                float3 tip = lerp(_Tip.rgb, _Dry.rgb, i.tint.x * i.tint.x * 0.6);
                float bladeR = Hash(float2(id + 9.0, i.tint.x * 7.0 + i.tint.y));
                tip = lerp(tip, _Dry.rgb, step(0.93, bladeR) * 0.7);                  // the odd dead blade
                float3 albedo = lerp(_Root.rgb, tip, smoothstep(0.0, 0.9, y)) * lerp(0.85, 1.15, i.tint.y) * lerp(0.75, 1.2, bladeR);
                albedo = PastureTint(albedo, i.grows);
                // Midrib: blades fold along their centre, so one half catches more light.
                float side = (local - lean * y * y) / max(width, 1e-3);
                albedo *= lerp(0.78, 1.08, saturate(side * 0.5 + 0.5));

                albedo = lerp(albedo, petal, bloom);

                float2 m = (i.positionWS.xz - _GroundMaskRect.xy) * _GroundMaskRect.zw;
                float shade = (all(m > 0) && all(m < 1)) ? SAMPLE_TEXTURE2D(_GroundMask, sampler_GroundMask, m).r : 1.0;
                Light L = GetMainLight(TransformWorldToShadowCoord(i.positionWS));
                L.shadowAttenuation *= CloudShadow(i.positionWS);
                float3 n = float3(0, 1, 0);
                float ndl = 0.55 + 0.45 * saturate(L.direction.y);
                float3 V = normalize(GetWorldSpaceViewDir(i.positionWS));
                float through = pow(saturate(dot(V, -L.direction)), 4.0) * 0.6 * y;  // backlit blades glow
                float ao = lerp(0.45, 1.0, y);
                float3 col = albedo * (L.color * L.shadowAttenuation * lerp(0.35, 1.0, shade) * (ndl + through) + SampleSH(n) * lerp(0.5, 1.0, shade)) * ao;
                col = MixFog(col, i.fogFactor);
                return half4(col, alpha);
            }
            ENDHLSL
        }
    }
}
