// Meadow grass (World/Grass.cs): tufts of arching blades from the plant texture (GrassBake),
// dark at the root, sun-bleached at the tip, swaying in the wind, shaded by the baked ground
// mask so the grass by the sheep sits in its shadow. What grows where (Pasture.hlsl) turns
// some tufts into clover, buttercups, daisies or seed heads.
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
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE _MAIN_LIGHT_SHADOWS_SCREEN
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 _Root, _Tip, _Dry;
            CBUFFER_END
            TEXTURE2D(_GroundMask); SAMPLER(sampler_GroundMask);
            float4 _GroundMaskRect;
            TEXTURE2D(_LandMap);
            TEXTURE2D(_GrassPlants); SAMPLER(sampler_GrassPlants); // 1024 x 512

            struct Attributes { float4 positionOS : POSITION; float4 uv : TEXCOORD0; }; // card * 2 + u, v; zw the clump's root in its tile
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float2 uv : TEXCOORD1;
                float3 tip : TEXCOORD2;
                float3 petal : TEXCOORD4;
                float3 root : TEXCOORD7;
                float3 sun : TEXCOORD3;      // sun and sky on the clump, worked out at its corners:
                float3 sky : TEXCOORD5;      // they change over metres, a blade over millimetres
                float4 air : TEXCOORD6;
            };

            #include "FleeceNoise.hlsl"
            #include "Pasture.hlsl"

            float Hash(float2 p) { return frac(sin(dot(p, float2(127.1, 311.7))) * 43758.5453); }

            Varyings vert(Attributes v)
            {
                Varyings o;
                float3 root = TransformObjectToWorld(float3(v.uv.z, 0, v.uv.w));
                float3 wp = TransformObjectToWorld(v.positionOS.xyz);
                float h = v.uv.y, card = floor(v.uv.x * 0.5), u = v.uv.x - card * 2.0;
                float2 m = (root.xz - _GroundMaskRect.xy) * _GroundMaskRect.zw;
                root.y = SAMPLE_TEXTURE2D_LOD(_LandMap, sampler_LinearClamp, m, 0).r; // the ground here
                float r = Hash(root.xz), r2 = Hash(root.zx + 3.1);
                float pick = frac(r * 7.0 + r2 * 13.0 + card * 0.381);
                float4 grows = PastureMixLod0(root.xz);

                // Which plant this card is.
                float4 odds = float4(grows.x * 0.55, grows.y * 0.09, grows.z * 0.07, 0.008 + grows.w * 0.06);
                float cell = floor(r2 * 3.999), tall = 1.0;
                o.petal = float3(0.55, 0.36, 0.44);                                                                 // clover
                if (pick < odds.x) { cell = 5.0; tall = 0.62; }
                else if (pick < odds.x + odds.y) { cell = 6.0; tall = 1.15; o.petal = float3(0.75, 0.50, 0.02); }   // buttercup
                else if (pick < odds.x + odds.y + odds.z) { cell = 7.0; o.petal = float3(0.74, 0.74, 0.68); }       // daisy
                else if (pick > 1.0 - odds.w) { cell = 4.0; tall = 1.9; o.petal = float3(0.36, 0.27, 0.12); }       // seed heads
                wp.y *= tall;
                if (tall > 1.5) wp.xz = lerp(root.xz, wp.xz, 0.6);

                // Far off a tuft first takes on the colour of the meadow, then sinks into it, each at its own
                // distance (22-39 m), so the field of blades has no edge. A sunken tuft draws nothing.
                float away = distance(root.xz, _WorldSpaceCameraPos.xz);
                float stand = saturate((lerp(22.0, 39.0, frac(r * 5.0 + r2 * 3.0)) - away) / 8.0);
                float merge = smoothstep(7.0, 27.0, away);
                wp.y = wp.y * stand + root.y; wp.xz = lerp(root.xz, wp.xz, smoothstep(0.0, 0.3, stand));

                float t = _Time.y;
                float gust = sin(t * 1.3 + root.x * 0.11 + root.z * 0.07) * 0.5 + 0.5;
                float sway = sin(t * 2.4 + root.x * 0.9 + root.z * 0.6) * (0.03 + 0.06 * gust);
                wp.xz += float2(sway, sway * 0.6) * h * h * tall * stand;
                o.positionWS = wp;
                o.positionCS = TransformWorldToHClip(wp);
                if (r > 0.5) u = 1.0 - u;
                o.uv = (float2(fmod(cell, 4.0), floor(cell * 0.25)) + float2(u, h)) * float2(0.25, 0.5);

                float3 tip = lerp(_Tip.rgb, _Dry.rgb, r * r * 0.5 + (cell == 4.0 ? 0.3 : 0.0) + 0.6 * step(0.94, frac(pick * 31.0)));
                float even = lerp(0.85, 1.18, r2);
                o.tip = PastureTint(tip, grows) * even;
                o.root = PastureTint(GrassGround(_Root.rgb, _Tip.rgb), grows) * even;
                float3 meadow = PastureTint(MEADOW_GREEN, grows) * MeadowDrift(MeadowToneLod0(root.xz));
                o.tip = lerp(o.tip, meadow * 1.45, merge * 0.85);
                o.root = lerp(o.root, meadow * 1.0, merge * 0.85);
                o.petal = lerp(o.petal, meadow * 2.0, merge * 0.6);
                float shade = (all(m > 0) && all(m < 1)) ? SAMPLE_TEXTURE2D_LOD(_GroundMask, sampler_GroundMask, m, 0).r : 1.0;
                Light L = GetMainLight(TransformWorldToShadowCoord(wp + float3(0, 0.05, 0)));
                o.sun = L.color * L.shadowAttenuation * CloudShadow(root) * lerp(0.35, 1.0, shade) * (0.55 + 0.45 * saturate(L.direction.y));
                // Backlit blades glow.
                float through = pow(saturate(dot(normalize(_WorldSpaceCameraPos - wp), -L.direction)), 4.0) * 0.6;
                o.sun *= 1.0 + through * h / (0.55 + 0.45 * saturate(L.direction.y));
                o.sky = SampleSH(float3(0, 1, 0)) * lerp(0.5, 1.0, shade);
                o.air = HazeAt(wp);
                return o;
            }

            half4 frag(Varyings i) : SV_Target
            {
                float4 plant = SAMPLE_TEXTURE2D(_GrassPlants, sampler_GrassPlants, i.uv);
                // Smaller mips lose thin blades: grow them back, then keep the outline a pixel wide.
                float2 px = fwidth(i.uv) * float2(1024, 512);
                float mip = max(0.0, 0.5 * log2(max(dot(px, px) * 0.5, 1e-6)));
                float a = plant.a * (1.0 + min(mip, 5.0) * 0.20);
                float alpha = saturate((a - 0.5) / max(fwidth(a), 0.02) + 0.5);
                clip(alpha - 0.05);

                float y = plant.r;
                float3 albedo = lerp(i.root, i.tip, smoothstep(0.05, 0.95, y)) * lerp(0.45, 1.2, plant.g);
                float3 petal = plant.b < 0.75 ? float3(0.70, 0.42, 0.02) : i.petal; // the daisy's yellow eye
                albedo = lerp(albedo, petal * plant.g, step(0.4, plant.b));

                float3 col = albedo * (i.sun + i.sky) * lerp(0.62, 1.0, y);
                col = lerp(col, i.air.rgb, i.air.a);
                return half4(col, alpha);
            }
            ENDHLSL
        }
    }
}
