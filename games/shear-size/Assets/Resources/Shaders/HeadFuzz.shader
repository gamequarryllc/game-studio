// Hair along the outline of the sleeping head, so it ends in fuzz and not in a clean edge: very
// short dark hair on the face, soft fuzz round the ears, lock tips on the topknot and locks
// hanging over the brow. HeadFuzz.bytes (tools/blender/head.py) holds a root for every card; the
// vertex shader turns each to the camera and folds away those that are not on the outline.
// The normal is the way a card points. Colour: R corner / 3, G random, B length / 1.6 m,
// A what it is / 3: 0 face, 1 ear, 2 topknot, 3 a lock over the brow.
Shader "ShearSize/HeadFuzz"
{
    Properties { }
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
            #include "FleeceNoise.hlsl"
            #include "Fleece.hlsl"
            TEXTURE2D(_FleeceFringe); SAMPLER(sampler_FleeceFringe);
            TEXTURE2D(_FaceFuzz); SAMPLER(sampler_FaceFuzz);

            #include "Doze.hlsl"

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float4 color : COLOR; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                float4 uv : TEXCOORD2;  // z: 0 face, 0.25 ear, 1 lock tips, 2 a hanging lock, w: -1 to 1 across the card
                float4 slow : TEXCOORD3;
                float3 sun : TEXCOORD4;
            };

            Varyings vert(Attributes v)
            {
                Varyings o = (Varyings)0;
                float3 root = TransformObjectToWorld(v.positionOS.xyz), n = normalize(v.normalOS);
                float corner = floor(v.color.r * 3.0 + 0.5), kind = floor(v.color.a * 3.0 + 0.5), r = v.color.g, tall = v.color.b * 1.6;
                if (kind < 1.5) DozeMove(root, n, kind); // the wool on her head lies still
                float x = fmod(corner, 2.0) * 2.0 - 1.0, y = floor(corner * 0.5);
                float3 toCam = _WorldSpaceCameraPos - root;
                float dist = length(toCam), facing = abs(dot(n, toCam)) / dist;
                bool wool = kind > 1.5, outline = kind < 0.5 || (kind > 1.5 && kind < 2.5);
                float up = outline ? 1.0 - smoothstep(wool ? 0.14 : 0.08, wool ? 0.40 : 0.28, facing) : 1.0 - smoothstep(0.75, 0.95, facing);
                bool close = wool && outline && tall < 0.30;                                      // the fine tips for up close, and the big ones from further off
                if (wool && outline) up *= close ? 1.0 - smoothstep(11.0, 17.0, dist) : smoothstep(9.0, 16.0, dist);
                tall *= up * (close ? saturate(dist * 0.4) : clamp(dist / 34.0, outline ? 0.55 : 0.8, outline ? 1.7 : 1.25));    // the outline keeps a few pixels of fuzz far off
                if (tall < 0.03) { o.positionCS = float4(0, 0, -10, 1); return o; }              // folded away
                float3 side = normalize(cross(n, toCam));
                float width = wool ? (close ? 0.34 * saturate(dist * 0.4) : outline ? 0.80 : 0.42) : (outline ? 0.60 : 0.34);
                if (!outline) width *= lerp(1.0, 0.55, y);                                        // sprays narrow to the tip
                float sag = wool ? 0.22 * y * tall : 0.0;
                float3 wp = root + side * x * width + n * ((y * 1.12 - 0.12) * tall) - float3(0, sag, 0);
                o.positionWS = wp;
                // Wool takes the light of the topknot it lies on, not of its underside.
                o.normalWS = normalize(n * (kind > 2.5 ? 0.25 : 1.0) + toCam / dist * (outline ? 0.0 : 0.6) + float3(0, wool ? 0.35 : 0.0, 0));
                o.slow = FleeceSlow(wp);
                // A strip is squeezed to half its width or less, so the tips stay fine.
                o.uv = float4(r * 7.0 + x * width / (tall * (outline && wool ? 1.9 : wool ? 2.0 : 2.6)), y, kind < 0.5 ? 0.0 : kind < 1.5 ? 0.25 : kind - 1.0, x);
                Light L = GetMainLight(TransformWorldToShadowCoord(root + n * 0.4));
                o.sun = L.color * L.shadowAttenuation * CloudShadow(root);
                o.positionCS = TransformWorldToHClip(wp);
                return o;
            }

            half4 frag(Varyings i) : SV_Target
            {
                float3 p = i.positionWS, n = normalize(i.normalWS), V = normalize(GetWorldSpaceViewDir(p));
                float3 sunDir = _MainLightPosition.xyz, ambient = SampleSH(n) * float3(1.04, 1.0, 0.92) + _MainLightColor.rgb * float3(0.060, 0.046, 0.030), col;
                // Hairs get shorter toward the sides of a card, so none of them ends square.
                float2 uv = float2(i.uv.x, i.uv.y / (1.02 - 0.80 * i.uv.w * i.uv.w));
                float2 dx = ddx(uv), dy = ddy(uv);
                float a;
                [branch] if (i.uv.z > 0.5)
                {
                    half4 t;
                    [branch] if (i.uv.z > 1.5) t = SAMPLE_TEXTURE2D_GRAD(_FaceFuzz, sampler_FaceFuzz, uv, dx, dy);
                    else t = SAMPLE_TEXTURE2D_GRAD(_FleeceFringe, sampler_FleeceFringe, uv, dx, dy);
                    a = t.a;
                    col = FleeceLit(FleeceColor(i.slow, (t.r - 0.5) * 0.6), n, V, sunDir, i.sun, ambient, lerp(0.70, 0.98, i.uv.y) * lerp(0.78, 1.12, t.r));
                }
                else
                {
                    half4 t = SAMPLE_TEXTURE2D_GRAD(_FaceFuzz, sampler_FaceFuzz, uv, dx, dy);
                    a = t.a;
                    // The colour of the face, and the sun lights up the thin tips from behind.
                    float3 albedo = float3(0.0105, 0.0094, 0.0090) * lerp(0.6, 1.7, t.r) * (i.uv.z > 0.1 ? 1.5 : 1.0);
                    // White round the muzzle, as Face.shader has it.
                    albedo = lerp(albedo, float3(0.260, 0.245, 0.225) * lerp(0.6, 1.15, t.r), (i.uv.z > 0.1 ? 0.0 : 1.0) * smoothstep(25.5, 31.5, ToHead(p).x + (t.r - 0.5) * 5.0));
                    float wrapped = saturate((dot(n, sunDir) + 0.5) / 1.5), back = pow(saturate(dot(V, -sunDir)), 3.0);
                    col = albedo * (i.sun * wrapped * 0.4 + ambient * 1.2) + float3(0.0085, 0.0070, 0.0060) * i.sun * back * i.uv.y * i.uv.y * t.r;
                    col += ambient * 0.007 * t.r;
                }
                a *= step(uv.y, 1.0);
                a = saturate((a - 0.42) / max(fwidth(a), 0.02) + 0.5);
                clip(a - 0.05);
                return half4(Haze(col, p), a);
            }
            ENDHLSL
        }
    }
}
