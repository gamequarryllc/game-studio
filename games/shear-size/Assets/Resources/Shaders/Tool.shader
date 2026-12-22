// The tool in hand (tools/blender/tools.py). Vertex colour: R steel, G black rubber or
// plastic, B brass; G and B together are red paint (enamel over metal, with a clear
// coat). A marks a ground cutting edge on steel, which is polished brighter.
// Steel is metallic and mirrors the sky, with fine brushing along the blade.
// The vehicles have been worked hard (_Used 1): paint faded, chipped and rubbed off the
// edges (A on paint and plastic: 1 on an edge, 0 inside a face), dust on top, dried mud
// and grass below, dull and rust-freckled steel.
Shader "ShearSize/Tool"
{
    Properties
    {
        _Wear ("Wear", Float) = 0.3
        _Paint ("Paint", Color) = (0.761, 0.231, 0.180, 1)   // #C23B2E
        _Coat ("Paint clear coat", Range(0, 1)) = 0.6
        _Used ("Worked hard", Range(0, 1)) = 0
        _Ground ("Height of the ground in the model, m", Float) = -1.03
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
                float _Used;
                float _Ground;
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

                [branch] if (_Used > 0.0)
                {
                    float3 p = i.positionOS;
                    float broad = FleeceNoise3(p * 2.7 + 5.0), mid = FleeceNoise3(p * 17.0 + 31.0), fine = FleeceNoise3(p * 75.0 + 11.0), grit = FleeceNoise3(p * 260.0);
                    float runs = FleeceNoise3(float3(p.x * 13.0, p.y * 1.6, p.z * 13.0) + 47.0);
                    float up = saturate(n.y), low = 1.0 - smoothstep(0.05, 0.75, p.y - _Ground);
                    float ragged = (mid - 0.5) * 0.9 + (fine - 0.5) * 0.6;
                    float skin = paint + plastic;

                    // Sun-bleached paint, duller and chalkier on top, rubbed uneven.
                    float3 faded = lerp(dot(base, float3(0.3, 0.59, 0.11)).xxx * float3(1.35, 1.05, 0.95), base, 0.62) * 1.12;
                    base = lerp(base, faded, paint * _Used * saturate(0.15 + 0.55 * up + (broad - 0.5) * 1.1));
                    base *= 1.0 + paint * _Used * ((mid - 0.5) * 0.22 + (runs - 0.5) * 0.22);

                    // Worn edges and stray chips: dark primer round bare, dull metal that has started to rust.
                    float rub = max(edge * (0.45 + 0.75 * broad) + ragged * 0.85 - 0.06, (mid - 0.72) * 3.2 + (fine - 0.5) * 0.9 + (broad - 0.62) * 1.4);
                    float primer = smoothstep(0.52, 0.60, rub) * paint * _Used, bare = smoothstep(0.66, 0.76, rub) * paint * _Used;
                    float rust = smoothstep(0.42, 0.72, fine * 0.5 + broad * 0.5);
                    base = lerp(base, float3(0.050, 0.022, 0.014), primer);
                    base = lerp(base, lerp(float3(0.30, 0.29, 0.28), float3(0.115, 0.042, 0.016), rust), bare);
                    metal = max(metal, bare * (1.0 - rust));
                    paint *= 1.0 - primer;
                    rough = lerp(rough, lerp(0.46, 0.85, rust), primer);
                    // Rubber and plastic go grey where they are handled.
                    base += plastic * _Used * (0.020 * saturate(edge + ragged) + 0.012 * mid);
                    // Steel: smeared, with rust freckles.
                    float freckle = smoothstep(0.66, 0.80, fine * 0.65 + grit * 0.35 + (mid - 0.5) * 0.25 + (broad - 0.5) * 0.45) * steel * _Used;
                    base = lerp(base * lerp(1.0, lerp(0.62, 0.92, mid), steel * _Used), float3(0.16, 0.062, 0.024), freckle * 0.85);
                    metal *= 1.0 - 0.8 * freckle;
                    rough = lerp(rough, rough + 0.10 + 0.22 * mid, (steel * (1.0 - edge) + paint) * _Used);

                    // Dust settles on top and in runs down the sides; mud and grass are thrown up from the ground.
                    float dust = saturate(up * (0.10 + 0.75 * smoothstep(0.35, 0.85, broad * 0.75 + fine * 0.25)) + 0.30 * smoothstep(0.55, 0.85, runs)) * (1.0 - 0.6 * edge * skin);
                    float mud = smoothstep(0.50, 0.66, low * 0.62 + (mid - 0.5) * 0.55 + (fine - 0.5) * 0.35 + (broad - 0.5) * 0.5);
                    float grass = smoothstep(0.56, 0.80, runs * 0.55 + mid * 0.45) * smoothstep(0.0, 0.5, low) * 0.65;
                    float fleck = smoothstep(0.82, 0.88, FleeceNoise3(p * 60.0 + 3.0)) * (0.2 + 0.8 * low); // spatter
                    base = lerp(base, float3(0.150, 0.120, 0.082) * lerp(0.75, 1.2, grit), dust * 0.55 * _Used);
                    base = lerp(base, float3(0.040, 0.052, 0.014), grass * _Used);
                    float cake = max(mud, fleck * 0.8) * _Used;
                    base = lerp(base, float3(0.072, 0.050, 0.031) * lerp(0.6, 1.35, fine * 0.6 + grit * 0.4), cake * 0.92);
                    float dull = saturate(max(max(cake, grass * _Used), dust * 0.8 * _Used));
                    metal *= 1.0 - dull; paint *= 1.0 - dull;
                    rough = lerp(rough, 0.92, dull);
                    paint *= lerp(1.0, saturate(1.15 - 0.9 * mid), _Used); // what is left of the shine is smeared
                }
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
