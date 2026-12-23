// The copses on the far fells (World/FarTrees.cs): each tree one upright card that turns to the eye, cut
// out of Trees.png (tools/blender/treesheet.py). The sheet holds the leaves' own normals and how much sky
// gets to them, so the evening sun models each crown as it would a real one, from whichever side it comes.
// Position: the tree's foot. UV0: x, y this corner's place on the card in metres, z, w on the sheet.
// Colour: four times the tree's own green, linear; A 0 when the picture is mirrored.
Shader "ShearSize/FarTree"
{
    Properties
    {
        _Sheet ("Trees.png", 2D) = "white" {}
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "TransparentCutout" "Queue" = "AlphaTest" }
        Cull Off

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            AlphaToMask On
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            #include "FleeceNoise.hlsl"
            TEXTURE2D(_Sheet); SAMPLER(sampler_Sheet);

            struct Attributes { float4 positionOS : POSITION; float4 color : COLOR; float4 uv : TEXCOORD0; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float2 uv : TEXCOORD1;
                half3 tint : TEXCOORD2;
                half3 right : TEXCOORD3; // the way the picture's right points
                half3 to : TEXCOORD4;    // the way to the eye
                half up : TEXCOORD5;     // metres above the foot
            };

            Varyings vert(Attributes v)
            {
                Varyings o;
                float3 foot = TransformObjectToWorld(v.positionOS.xyz), to = _WorldSpaceCameraPos - foot;
                to.y = 0.0; to = normalize(to + float3(1e-4, 0.0, 0.0));
                float3 right = float3(-to.z, 0.0, to.x);
                o.positionWS = foot + right * v.uv.x + float3(0.0, v.uv.y, 0.0);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.uv = v.uv.zw; o.tint = v.color.rgb * 0.25; o.to = to; o.up = v.uv.y;
                o.right = right * (v.color.a > 0.5 ? 1.0 : -1.0);
                return o;
            }

            half4 frag(Varyings i) : SV_Target
            {
                float4 leaf = SAMPLE_TEXTURE2D_BIAS(_Sheet, sampler_Sheet, i.uv, 0.5); // a little soft: less flicker as you look round (MomentsProbe.TheFarWoodsShimmer)
                float alpha = saturate((leaf.a - 0.45) / max(fwidth(leaf.a), 0.05) + 0.5);
                clip(alpha - 0.05);
                float2 q = leaf.rg * 2.0 - 1.0;
                float3 n = normalize(i.right * q.x + float3(0.0, q.y, 0.0) + i.to * sqrt(saturate(1.0 - dot(q, q))));
                float3 p = i.positionWS, V = normalize(_WorldSpaceCameraPos - p);
                float open = lerp(0.26, 1.0, smoothstep(0.02, 0.68, leaf.b)) * lerp(0.60, 1.0, saturate(i.up * 0.22)); // the foot of a wood is dark
                Light L = GetMainLight();
                float3 sun = L.color * CloudShadow(p);
                float wrap = saturate((dot(n, L.direction) + 0.25) / 1.25);
                float behind = saturate(dot(V, -L.direction) * 0.6 + 0.4);
                float glow = behind * behind * saturate(0.75 - dot(n, L.direction) * 0.5) * leaf.b * 0.35; // thin leaves against the sun
                float3 col = i.tint * ((sun * wrap + SampleSH(n) * lerp(0.75, 1.0, saturate(n.y))) * open + float3(1.25, 1.15, 0.45) * sun * glow);
                return half4(Haze(col, p), alpha);
            }
            ENDHLSL
        }
    }
}
