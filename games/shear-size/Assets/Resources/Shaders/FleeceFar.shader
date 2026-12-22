// The sheep's fleece seen from a distance (everything outside the cuttable
// patch). No shells: weathered fleece colour, blocky lumps at three scales as
// normal detail, and the same wrapped light and fog as the near wool.
Shader "ShearSize/FleeceFar"
{
    Properties
    {
        _TipColor ("Tip colour", Color) = (0.62, 0.59, 0.52, 1)
        _DeepColor ("Crevice colour", Color) = (0.42, 0.39, 0.33, 1)
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        CBUFFER_START(UnityPerMaterial)
            float4 _TipColor;
            float4 _DeepColor;
        CBUFFER_END
        // The moving fine grid draws inside this rect; the far body steps aside there.
        float4 _WoolWindow;
        // How much of the fleece has been shorn, 0.5 m cells over the whole sheep (WoolField).
        TEXTURE2D(_WoolShornMap); SAMPLER(sampler_WoolShornMap);
        float4 _WoolShornRect; // x0, z0, 1/width, 1/depth
        float ShornAt(float3 wp)
        {
            float2 uv = (wp.xz - _WoolShornRect.xy) * _WoolShornRect.zw;
            return SAMPLE_TEXTURE2D_LOD(_WoolShornMap, sampler_WoolShornMap, uv, 0).r;
        }
        // How far inside the window a point is (negative outside).
        float Inside(float2 p) { float2 a = min(p - _WoolWindow.xy, _WoolWindow.zw - p); return min(a.x, a.y); }
        // The mesh carries on 1 m into the window as a skirt that dives under the fine grid.
        bool InWindow(float3 wp) { return Inside(wp.xz) > 0.98; }
        // The far body sinks by the shorn share of its wool (uv.x holds the original depth).
        // uv.y holds the display-only lumps: they fade out over the 6 m before the fine
        // grid, which does not have them, so the two surfaces meet at one height.
        float4 _Breath; // x: rise of the ribcage in metres (Breathing.cs)
        // Mirrors Breathing.Lift: nothing at the fine grid, which stays still, full 30 m away from it.
        float BreathLift(float3 wp, float outside)
        {
            float2 d = (wp.xz - float2(15.0, 0.0)) / float2(50.0, 45.0);
            return _Breath.x * smoothstep(0.0, 30.0, outside) * exp(-dot(d, d)) * saturate(wp.y / 12.0);
        }
        float3 Sink(float3 wp, float2 wool)
        {
            float2 o = max(max(_WoolWindow.xy - wp.xz, wp.xz - _WoolWindow.zw), 0.0);
            wp.y -= wool.x * ShornAt(wp) + wool.y * (1.0 - smoothstep(0.0, 6.0, length(o)));
            wp.y += BreathLift(wp, length(o));
            if (Inside(wp.xz) > 0.5) wp.y -= 2.0;
            return wp;
        }
        ENDHLSL

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE _MAIN_LIGHT_SHADOWS_SCREEN
            #pragma multi_compile_fragment _ _SHADOWS_SOFT _SHADOWS_SOFT_LOW _SHADOWS_SOFT_MEDIUM _SHADOWS_SOFT_HIGH
            #pragma multi_compile_fog
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float2 uv : TEXCOORD0; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                float fogFactor : TEXCOORD2;
            };

            #include "FleeceNoise.hlsl"

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionWS = Sink(TransformObjectToWorld(v.positionOS.xyz), v.uv.xy);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.fogFactor = ComputeFogFactor(o.positionCS.z);
                return o;
            }

            half4 frag(Varyings i) : SV_Target
            {
                float3 p = i.positionWS;
                if (InWindow(p)) discard;
                float shorn = ShornAt(p);
                float3 n = normalize(i.normalWS);
                float dist = distance(p, _WorldSpaceCameraPos);
                float crevice = FleeceFarSurface(p, n, dist);
                float3 albedo = lerp(_TipColor.rgb, _DeepColor.rgb, FleeceMottle(p));
                // Shorn ground seen from afar: cream stubble over pink skin, no fleece lumps.
                float3 shornCol = SRGBToLinear(float3(0.80, 0.68, 0.61));
                float bare = smoothstep(0.55, 0.95, shorn);
                albedo = lerp(lerp(albedo, SRGBToLinear(float3(0.86, 0.82, 0.72)), smoothstep(0.1, 0.5, shorn) * 0.6), shornCol, bare);
                crevice = lerp(crevice, 1.0, bare);
                n = normalize(lerp(n, normalize(i.normalWS), bare));

                float3 V = normalize(GetWorldSpaceViewDir(p));
                Light L = GetMainLight(TransformWorldToShadowCoord(p));
                L.shadowAttenuation *= CloudShadow(p);
                float3 ambient = SampleSH(n) * float3(1.04, 1.0, 0.92);
                float3 col = FleeceFarLit(albedo, n, V, L.direction, L.color * L.shadowAttenuation, ambient, crevice);
                col = MixFog(col, i.fogFactor);
                return half4(col, 1);
            }
            ENDHLSL
        }

        Pass
        {
            Name "ShadowCaster"
            Tags { "LightMode" = "ShadowCaster" }
            ZWrite On
            ColorMask 0
            HLSLPROGRAM
            #pragma vertex vertShadow
            #pragma fragment fragShadow
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Shadows.hlsl"
            float3 _LightDirection;
            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float2 uv : TEXCOORD0; };
            struct ShadowV { float4 positionCS : SV_POSITION; float3 positionWS : TEXCOORD0; };
            ShadowV vertShadow(Attributes v)
            {
                float3 wp = Sink(TransformObjectToWorld(v.positionOS.xyz), v.uv.xy);
                float3 wn = TransformObjectToWorldNormal(v.normalOS);
                float4 cs = TransformWorldToHClip(ApplyShadowBias(wp, wn, _LightDirection));
                #if UNITY_REVERSED_Z
                    cs.z = min(cs.z, UNITY_NEAR_CLIP_VALUE);
                #else
                    cs.z = max(cs.z, UNITY_NEAR_CLIP_VALUE);
                #endif
                ShadowV o; o.positionCS = cs; o.positionWS = wp;
                return o;
            }
            half4 fragShadow(ShadowV i) : SV_Target { if (InWindow(i.positionWS)) discard; return 0; }
            ENDHLSL
        }
    }
}
