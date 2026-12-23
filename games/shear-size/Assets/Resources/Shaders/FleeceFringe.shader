// Lock tips along the outline of the fleece, so it ends in fuzz and not in a clean edge.
// Cards lie all over the body (WorldBuilder.Fringe). The vertex shader stands one up only
// where the surface turns edge-on to the camera and folds every other card to nothing.
Shader "ShearSize/FleeceFringe"
{
    Properties { }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "TransparentCutout" "Queue" = "AlphaTest" }
        Cull Off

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
            #include "Fleece.hlsl"
            #include "FleeceBody.hlsl"
            TEXTURE2D(_FleeceFringe); SAMPLER(sampler_FleeceFringe);
            TEXTURE2D(_WoolCur); SAMPLER(sampler_WoolCur);
            float4 _WoolOrigin; // x0, z0, size, cell

            // uv: x -1..1 across, y 0 root, 1 tip. uv2: wool depth, a random number.
            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float2 uv : TEXCOORD0; float2 uv2 : TEXCOORD1; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                float3 uv : TEXCOORD2; // z: 1 at the tip
                float4 slow : TEXCOORD3;
            };

            Varyings vert(Attributes v)
            {
                Varyings o = (Varyings)0;
                float3 root = v.positionOS.xyz;
                float3 n = normalize(v.normalOS);
                float inside = Inside(root.xz);
                if (inside > 0.5) root.y = SAMPLE_TEXTURE2D_LOD(_WoolCur, sampler_WoolCur, (root.xz - _WoolOrigin.xy) / _WoolOrigin.z, 0).r * 48.0;
                else root = OnBody(root, v.uv2.x);
                float3 toCam = _WorldSpaceCameraPos - root;
                float dist = length(toCam), facing = dot(n, toCam) / dist;
                float up = 1.0 - smoothstep(0.16, 0.42, abs(facing));
                up *= smoothstep(8.0, 14.0, dist);                                   // closer, the shells do this
                up *= 1.0 - smoothstep(0.05, 0.35, ShornAt(root).g);                 // shorn ground has no locks
                up *= saturate(v.uv2.x / 0.25);
                float tall = clamp(dist * 0.011, 0.14, 1.1) * (0.7 + 0.6 * v.uv2.y) * up;
                if (tall < 0.03) { o.positionCS = float4(0, 0, -10, 1); return o; }  // folded away
                float3 side = normalize(cross(n, toCam));
                float width = 0.85;
                float3 wp = root + side * v.uv.x * width + n * (v.uv.y * tall - 0.18 * tall - 0.02);
                o.positionWS = wp;
                o.normalWS = n;
                o.slow = FleeceSlow(wp);
                // One repeat of the strip is eight times as wide as it is tall.
                o.uv = float3(v.uv2.y * 7.0 + v.uv.x * width / (tall * 5.0 + 0.01), v.uv.y, v.uv.y);
                o.positionCS = TransformWorldToHClip(wp);
                return o;
            }

            half4 frag(Varyings i) : SV_Target
            {
                half4 t = SAMPLE_TEXTURE2D(_FleeceFringe, sampler_FleeceFringe, i.uv.xy);
                clip(t.a - 0.42);
                float3 p = i.positionWS, n = normalize(i.normalWS);
                float3 V = normalize(GetWorldSpaceViewDir(p));
                Light L = GetMainLight(TransformWorldToShadowCoord(p));
                float3 light = L.color * L.shadowAttenuation * CloudShadow(p);
                float3 ambient = FleeceAmbient(n);
                float open = lerp(0.72, 1.05, i.uv.z) * FleeceShade(p);
                float3 col = FleeceLit(FleeceColor(i.slow, (t.r - 0.5) * 0.35), n, V, L.direction, light, ambient, open);
                return half4(FleeceGlow(Haze(col, i.positionWS), p, 1.0, n, V, WoolGlowAt(p), saturate(i.uv.z * 0.55 + (t.r - 0.5) * 1.6 + 0.2)), 1);
            }
            ENDHLSL
        }
    }
}
