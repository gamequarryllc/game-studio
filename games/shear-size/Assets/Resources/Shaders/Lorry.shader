// The wool lorries (tools/blender/lorry.py): sun-bleached paint chipped on its edges, rust where
// water stands, dust on top and dried mud below, real-looking glass, timber and hessian, in
// one draw call. Vertex colour RGB is the albedo (sRGB); A holds what the surface is and how
// worn: class * 32 + wear * 31 (see lorry.py). The normal's length is baked occlusion, with 2
// added on what rolls. All weathering is in object space (the lorry's own axes), so it stays
// on the lorry while it drives.
Shader "ShearSize/Lorry"
{
    Properties
    {
        _Wear ("How worn the paint is", Range(0, 1)) = 1
        _Mud ("How muddy", Range(0, 1)) = 1
        _Lift ("Height of the origin above the ground (wheels, bales)", Float) = 0
        _Cab ("How far the cab stands from the lorries' own (the semi)", Vector) = (0, 0, 0, 0)
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        CBUFFER_START(UnityPerMaterial)
            float _Wear;
            float _Mud;
            float _Lift; float4 _Cab;
        CBUFFER_END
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
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            #include "FleeceNoise.hlsl"

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float4 color : COLOR; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float4 normalWS : TEXCOORD1;   // w: occlusion
                float4 color : TEXCOORD2;
                float3 positionOS : TEXCOORD3;
                float3 normalOS : TEXCOORD4;
                float rolls : TEXCOORD5;       // 1 on a wheel
            };

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                float len = length(v.normalOS);
                o.rolls = step(1.5, len);
                o.normalWS = float4(TransformObjectToWorldNormal(v.normalOS), len - 2.0 * o.rolls);
                o.normalOS = v.normalOS / max(len, 1e-4);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.color = v.color;
                o.positionOS = v.positionOS.xyz;
                return o;
            }

            // The lorry's own axes (see lorry.py): x forward, y to its left, z up. The meshes are
            // written in them, as Unity's x forward, z left, y up.
            float3 ToLocal(float3 os) { return os.xzy; }

            float In(float2 p, float2 lo, float2 hi, float soft)
            {
                float2 d = min(p - lo, hi - p);
                return smoothstep(-soft, soft, min(d.x, d.y));
            }

            // What is seen through the glass: the ray is followed to the far side of the cab, past
            // the seat back and the steering wheel; where it leaves by another window, daylight.
            float3 Interior(float3 o, float3 d, float3 dirWS)
            {
                const float3 lo = float3(-0.02, -0.82, 0.70), hi = float3(1.00, 0.82, 1.98);
                d = d + (abs(d) < 1e-4) * 1e-4;
                float3 t = ((d > 0.0 ? hi : lo) - o) / d;
                float te = min(t.x, min(t.y, t.z));
                float3 q = o + d * te;
                float day = t.z <= te ? 0.0
                    : t.y <= te ? In(q.xz, float2(0.09, 1.47), float2(0.66, 1.86), 0.012)
                    : d.x > 0.0 ? In(float2(abs(q.y), q.z), float2(0.03, 1.47), float2(0.76, 1.86), 0.012)
                    : In(float2(abs(q.y), q.z), float2(-1.0, 1.52), float2(0.30, 1.78), 0.012) * 0.25;
                float3 sky = GlossyEnvironmentReflection(dirWS, 0.35, 1.0) * float3(0.20, 0.225, 0.21);
                float3 col = lerp(float3(0.018, 0.018, 0.016) * (0.6 + 0.6 * saturate(q.z - 0.9)), sky, day);
                // The bench: a cracked leather back with pressed flutes.
                float ts = (0.20 - o.x) / d.x;
                float3 s = o + d * ts;
                if (ts > 0.0 && ts < te && abs(s.y) < 0.74)
                {
                    float top = 1.50 - 0.05 * pow(abs(s.y) / 0.74, 6.0);
                    float flute = 0.75 + 0.25 * abs(sin(s.y * 26.0));
                    col = lerp(col, float3(0.085, 0.042, 0.022) * flute * lerp(0.35, 1.0, saturate((s.z - 1.15) * 3.0)), smoothstep(0.012, -0.012, s.z - top));
                }
                // The steering wheel, on the right.
                const float3 c = float3(0.64, -0.36, 1.50), n = float3(-0.5, 0.0, 0.8660);
                float tw = dot(c - o, n) / (abs(dot(d, n)) < 1e-3 ? 1e-3 : dot(d, n));
                if (tw > 0.0 && tw < te)
                {
                    float3 w = o + d * tw - c; float r = length(w);
                    float a = atan2(w.y, w.x * 0.866 + w.z * 0.5);
                    float rim = smoothstep(0.018, 0.012, abs(r - 0.205));
                    float spoke = smoothstep(0.011, 0.006, abs(sin(a * 1.5)) * r * 0.67) * step(r, 0.205);
                    col = lerp(col, float3(0.012, 0.011, 0.010), max(max(rim, spoke), smoothstep(0.045, 0.040, r)));
                }
                return col;
            }

            half4 frag(Varyings i) : SV_Target
            {
                float3 p = i.positionWS, n = normalize(i.normalWS.xyz), V = normalize(GetWorldSpaceViewDir(p));
                float3 l = ToLocal(i.positionOS), nl = normalize(ToLocal(i.normalOS));
                float rolls = step(0.5, i.rolls);
                l.z += _Lift;
                // How high this point stands for the mud. A wheel goes round, so there it is told by
                // the distance from the axle: worst on the tread, wherever that is just now.
                float h = lerp(l.z, _Lift + 0.32 - length(i.positionOS.xy), rolls);
                float ao = saturate(i.normalWS.w);
                float code = i.color.a * 255.0 + 0.2, kind = floor(code / 32.0), w = saturate((code - kind * 32.0) / 31.0);
                float edge = saturate(w * 2.0 - 1.0), seam = saturate(1.0 - w * 2.0);
                float3 base = pow(saturate(i.color.rgb), 2.2);
                float dist = distance(p, _WorldSpaceCameraPos), near = 1.0 - smoothstep(9.0, 13.0, dist);
                float up = saturate(nl.z) * (1.0 - rolls);

                // Noise at four sizes; the two finest only near by.
                float broad = FleeceNoise3(l * 2.3 + 5.0), hand = FleeceNoise3(l * 7.0 + 19.0);
                float mid = 0.5, fine = 0.5, runs = 0.5, grit = 0.5;
                [branch] if (near > 0.0)
                {
                    mid = lerp(0.5, FleeceNoise3(l * 24.0 + 31.0), near);
                    fine = lerp(0.5, FleeceNoise3(l * 90.0 + 11.0), near);
                    grit = lerp(0.5, FleeceNoise3(l * 300.0), near);
                    runs = lerp(0.5, FleeceNoise3(float3(l.x * 26.0, l.y * 26.0, l.z * 1.7) + 47.0), near);
                }
                float ragged = (mid - 0.5) * 0.9 + (fine - 0.5) * 0.55 + (hand - 0.5) * 0.5;

                float rough = 0.6, metal = 0.0, coat = 0.0;
                float3 bump = 0.0 /* in the lorry's axes */, glow = 0.0;
                float dustable = 1.0, mirror = 0.0;
                const float3 Rust = float3(0.105, 0.040, 0.016), RustPale = float3(0.155, 0.070, 0.032);
                const float3 Dust = float3(0.185, 0.155, 0.112), Mud = float3(0.150, 0.116, 0.078);

                if (kind < 0.5)            // painted steel
                {
                    float black = 1.0 - smoothstep(0.006, 0.020, base.g);
                    float cream = smoothstep(0.15, 0.25, base.r);
                    float lum = dot(base, float3(0.3, 0.59, 0.11));
                    // Bleached and chalky on top, deeper where it was sheltered.
                    float fade = saturate(0.20 + 0.65 * up + (broad - 0.5) * 1.1 + (hand - 0.5) * 0.4);
                    base = lerp(base, lerp(lum.xxx, base, 0.62) * lerp(1.75, 2.2, black) + 0.008, fade * 0.55);
                    base *= 1.0 + (mid - 0.5) * 0.12 + (runs - 0.5) * 0.22 * (1.0 - up);
                    rough = lerp(0.36, 0.62, fade) + (mid - 0.5) * 0.12;
                    coat = 1.0 - fade * lerp(0.7, 0.45, black);
                    // Edges rub through here and there, never all the way round; stray chips.
                    float where = smoothstep(0.42, 0.72, FleeceNoise3(l * 4.1 + 71.0));
                    float calm = max(up * 0.75, smoothstep(1.84, 1.92, l.z - _Cab.z));                     // the roof only fades
                    float rub = edge * (0.10 + 0.62 * where) + ragged * 0.75 * (1.0 - 0.5 * calm);
                    float chip = (mid - 0.76) * 3.0 + (fine - 0.5) * 0.7 + (broad - 0.62) * 1.4 + 0.22 - 0.30 * calm;
                    rub = max(rub, chip) * _Wear;
                    float primer = smoothstep(0.40, 0.46, rub), bare = smoothstep(0.52, 0.60, rub);
                    // Rust: along seams and the lower edges, in blisters, with tears run down from it.
                    float low = 1.0 - smoothstep(0.64, 0.90, h);
                    float wet = seam * (0.22 + 0.30 * where) + low * 0.40 * (1.0 - max(black, cream)) + cream * 0.15 - (0.10 + 0.16 * calm) * (1.0 - low) * (1.0 - cream) + (broad - 0.5) * 0.40 + (hand - 0.5) * 0.35 + (mid - 0.5) * 0.65 + (fine - 0.5) * 0.3;
                    float rust = smoothstep(0.34, 0.50, wet * _Wear);
                    float tears = smoothstep(0.62, 0.85, runs) * smoothstep(0.10, 0.40, wet + 0.12) * (1.0 - up) * 0.5;
                    base = lerp(base, base * float3(1.05, 0.72, 0.50) + float3(0.022, 0.008, 0.002), tears * (1.0 - black * 0.5));
                    base = lerp(base, float3(0.075, 0.035, 0.024), primer * (1.0 - black));
                    float3 metalCol = lerp(float3(0.21, 0.20, 0.19), lerp(Rust, RustPale, grit), smoothstep(0.35, 0.65, fine * 0.5 + hand * 0.5));
                    base = lerp(base, metalCol, bare);
                    base = lerp(base, lerp(Rust, RustPale, saturate(fine * 0.8 + grit * 0.5 - 0.2)), rust * 0.92);
                    float off = max(primer, rust);
                    rough = lerp(rough, 0.86, off); coat *= 1.0 - off;
                    metal = 0.6 * bare * (1.0 - rust) * step(0.5, 1.0 - fine * 0.7);
                }
                else if (kind < 1.5)       // black iron: old paint, scale and rust
                {
                    float rust = smoothstep(0.42, 0.66, broad * 0.4 + mid * 0.35 + fine * 0.25 + (1.0 - w) * 0.10);
                    base = lerp(base, lerp(Rust, RustPale, fine) * 0.55, rust * 0.62);
                    float polish = edge * smoothstep(0.45, 0.6, mid);
                    base = lerp(base, float3(0.24, 0.23, 0.22), polish * 0.5);
                    metal = 0.5 * (1.0 - rust); rough = lerp(0.50, 0.88, rust);
                }
                else if (kind < 2.5)       // dull chrome, pitted
                {
                    float pit = smoothstep(0.60, 0.74, fine * 0.55 + mid * 0.35 + broad * 0.15);
                    metal = 1.0 - pit * 0.9; rough = 0.20 + 0.18 * mid + pit * 0.5;
                    base = lerp(base * 0.9, Rust, pit * 0.8);
                }
                else if (kind < 3.5)       // rubber, grey with age; dirt packed in the tread
                {
                    base *= 1.0 + (mid - 0.5) * 0.4 + 0.5 * edge; base *= 1.0 - 0.5 * seam;
                    base = lerp(base, Dust * 0.7, (0.12 * seam + 0.18 * mid + 0.10 * runs));
                    rough = 0.88;
                }
                else if (kind < 4.5)       // glass
                {
                    float3 R = reflect(-V, n);
                    float F = 0.04 + 0.96 * pow(1.0 - saturate(dot(n, V)), 5.0);
                    float lens = smoothstep(0.10, 0.25, base.r);
                    dustable = 0.0; rough = 0.12; mirror = 1.0;
                    float smear = 0.05 + 0.10 * smoothstep(0.45, 0.8, hand * 0.6 + runs * 0.4);
                    float foot = 1.0 - smoothstep(1.47, 1.66, l.z - _Cab.z);
                    float film = saturate(w * (0.10 + 0.75 * foot) * smoothstep(0.15, 0.75, hand * 0.5 + mid * 0.5) + smear * 0.7);
                    if (lens > 0.5)
                    {
                        // Headlamp: fluted glass over a tarnished reflector.
                        float flute = 0.5 + 0.5 * sin(l.y * 520.0);
                        float3 deep = GlossyEnvironmentReflection(normalize(float3(-R.x, R.y, -R.z) + n * (flute - 0.5) * 0.5), 0.3, 1.0);
                        glow = deep * base * lerp(0.85, 1.35, flute * near + 0.5 * (1.0 - near)) * (0.55 + 0.45 * saturate(1.0 - w));
                        film *= 0.6;
                    }
                    else if (base.r > base.g * 2.0) { glow = base * (0.4 + 0.6 * GlossyEnvironmentReflection(R, 0.5, 1.0)); }   // the tail lamp
                    else
                    {
                        // The wipers have kept an arc clear.
                        float arc = length(float2(abs(l.y) - 0.285, l.z - _Cab.z - 1.885));
                        float swept = step(0.5, nl.x) * smoothstep(0.42, 0.405, arc) * smoothstep(0.07, 0.09, arc);
                        film = saturate(film + step(0.5, nl.x) * (1.0 - swept) * (0.08 + 0.18 * hand)) * lerp(1.0, 0.35, swept);
                        glow = near > 0.0 || dist < 30.0 ? Interior(l - _Cab.xyz, -ToLocal(TransformWorldToObjectDir(V)), -V) : float3(0.02, 0.022, 0.022);
                    }
                    base = Dust * 1.1;
                    glow *= 1.0 - film;
                    base *= film;
                }
                else if (kind < 5.5)       // timber: w is the way the grain runs
                {
                    float3 g = w < 0.25 ? l.xyz : w < 0.75 ? l.yxz : l.zxy;
                    float figure = 0.5, hair = 0.5;
                    if (near > 0.0)
                    {
                        figure = lerp(0.5, FleeceNoise3(float3(g.x * 2.5, g.yz * 55.0) + 3.0), near);
                        hair = lerp(0.5, FleeceNoise3(float3(g.x * 7.0, g.yz * 190.0) + 9.0), near);
                    }
                    base *= 1.0 + (figure - 0.5) * 0.75 + (hair - 0.5) * 0.45 + (broad - 0.5) * 0.35;
                    base = lerp(base, dot(base, float3(0.33, 0.34, 0.33)).xxx * float3(1.06, 1.02, 0.95) * 1.1, saturate(0.35 + 0.4 * up + (hand - 0.5)));
                    float check = smoothstep(0.24, 0.16, figure) * near;
                    base *= 1.0 - 0.65 * check;
                    // What is left of a coat of green on the sides of the bed.
                    float old = smoothstep(0.50, 0.62, broad * 0.35 + hand * 0.30 + figure * 0.35 - 0.10 * up) * step(1.02, l.z);
                    base = lerp(base, float3(0.050, 0.085, 0.052) * (0.8 + 0.5 * hair), old * 0.55);
                    rough = 0.88;
                }
                else if (kind < 6.5)       // hessian; w under 0.3 is rope
                {
                    if (w < 0.3)
                    {
                        float strand = sin((l.x + l.y * 0.8 + l.z * 0.9) * 330.0);
                        base *= lerp(1.0, 0.72 + 0.42 * strand * strand, near);
                    }
                    else
                    {
                        float3 an = abs(nl);
                        float3 tu = an.x > an.y ? float3(0, 1, 0) : float3(1, 0, 0), tv = float3(0, 0, 1);
                        if (an.z > max(an.x, an.y)) { tu = float3(1, 0, 0); tv = float3(0, 1, 0); }
                        float2 uv = float2(dot(l, tu), dot(l, tv)) * 150.0;
                        float perPixel = dist * 300.0 / (abs(UNITY_MATRIX_P._m11) * _ScreenParams.y);
                        float show = 1.0 - smoothstep(0.28, 0.7, perPixel);
                        float2 cell = floor(uv), f = frac(uv) * 2.0 - 1.0;
                        float over = abs(fmod(cell.x + cell.y, 2.0)), across = lerp(f.y, f.x, over);
                        float yarn = FleeceHash3(float3(lerp(cell.y, cell.x, over), over * 7.0 + 1.0, 3.0));
                        base *= lerp(1.0, (0.60 + 0.60 * (1.0 - across * across)) * (0.84 + 0.32 * yarn), show);
                        // Slubs in the yarn, creases, and grease from the wool soaking through.
                        float2 st = uv / 150.0;
                        base *= 1.0 + 0.22 * (FleeceNoise3(float3(st.x * 9.0, st.y * 130.0, 1.0)) + FleeceNoise3(float3(st.x * 130.0, st.y * 9.0, 7.0)) - 1.0) * near;
                        base *= lerp(float3(0.74, 0.70, 0.62), float3(1.10, 1.09, 1.06), smoothstep(0.30, 0.65, broad * 0.5 + hand * 0.5));
                        float3 bl = (float3(FleeceNoise3(l * float3(9, 9, 16) + 60.0), FleeceNoise3(l * float3(9, 9, 16) + 80.0), FleeceNoise3(l * float3(12, 12, 9) + 95.0)) - 0.5);
                        bl.z *= 0.8;
                        bump = bl * 0.55;
                    }
                    rough = 0.95;
                }
                else rough = 0.8;          // stalks

                // Dust lies on what faces up; mud is thrown up from the ground, most behind the wheels.
                if (dustable > 0.5)
                {
                    float hold = kind > 4.5 ? 0.35 : 1.0;
                    float lie = up * up * (0.20 + 0.65 * smoothstep(0.35, 0.80, broad * 0.55 + hand * 0.45)) * (0.7 + 0.6 * fine) + 0.18 * smoothstep(0.55, 0.9, runs) * (1.0 - up);
                    base = lerp(base, Dust * (0.8 + 0.4 * grit), saturate(lie * 0.55 * hold * (1.0 - edge * 0.5)));
                    float3 back = float3((l.x - 0.75) / 0.48, (l.x + 2.25) / 0.40, (l.x + 3.42) / 0.40);   // behind the wheels of either lorry
                    back = exp(-back * back);
                    float spray = back.x * 0.50 + max(back.y, back.z) * 0.26;
                    float height = h - (hand - 0.5) * 0.30 - (mid - 0.5) * 0.22;
                    float splash = (1.0 - smoothstep(0.25, 0.80 + spray, height)) * (0.55 + 0.45 * smoothstep(0.3, 0.6, mid)) * _Mud * (1.0 - 0.55 * smoothstep(2.05, 2.40, l.x)) * smoothstep(0.15, 0.55, broad * 0.5 + hand * 0.5 + (0.45 - h) * 0.8);
                    float fleck = smoothstep(0.62, 0.78, FleeceNoise3(l * float3(55.0, 55.0, 38.0) + 3.0) * 0.6 + FleeceNoise3(l * 170.0) * 0.4) * (1.0 - smoothstep(0.55, 1.15 + spray, h)) * near * _Mud;
                    float cake = saturate(max(splash * lerp(0.80, 0.60, kind == 3.0), fleck * 0.55));
                    if (kind > 6.5) cake *= 1.0 - 0.75 * step(0.35, base.r);     // the plate has been wiped
                    base = lerp(base, Mud * (kind == 3.0 ? 0.62 : 1.0) * (0.65 + 0.7 * fine) * (0.85 + 0.3 * hand), cake);
                    float dull = saturate(cake + lie * 0.7);
                    metal *= 1.0 - dull; coat *= 1.0 - dull; rough = lerp(rough, 0.93, dull);
                    bump += (float3(mid, fine, hand) - 0.5) * 0.12 * cake;
                }
                n = normalize(n + mul((float3x3)GetObjectToWorldMatrix(), bump.xzy));
                rough = saturate(rough);

                Light L = GetMainLight(TransformWorldToShadowCoord(p));
                float sun = L.shadowAttenuation * CloudShadow(p) * lerp(0.55, 1.0, ao);
                float ndl = saturate(dot(n, L.direction)), ndv = max(saturate(dot(n, V)), 0.12);   // rolled edges seen from behind must not flare
                float3 H = normalize(L.direction + V);
                float ndh = saturate(dot(n, H));
                float a2 = max(0.0012, rough * rough * rough * rough), d = ndh * ndh * (a2 - 1.0) + 1.0;
                float3 F0 = lerp(0.04, base, metal), F = F0 + (1.0 - F0) * pow(1.0 - ndv, 5.0) * (1.0 - rough * 0.8);
                float3 spec = min(a2 / (3.14159 * d * d + 1e-5) * 0.25, 5.0) * F;
                // The sunlit meadow all round throws light back up into the shaded front.
                float3 bounce = L.color * float3(0.070, 0.075, 0.042) * saturate(0.75 - 0.5 * n.y) * saturate(1.0 - dot(n, L.direction)) * ao;
                float3 col = base * (1.0 - metal) * (L.color * sun * ndl + SampleSH(n) * ao + bounce) + spec * L.color * ndl * sun;
                float3 R = reflect(-V, n);
                // What is mirrored below the horizon is meadow, not the probe's sky; glass and chrome
                // show a line of hills and trees along it.
                float bright = max(metal, mirror), hill = 0.03 + 0.16 * FleeceNoise3(R * 5.0 + 2.0);
                float3 env = GlossyEnvironmentReflection(R, rough, 1.0) * lerp(lerp(0.35, 1.0, smoothstep(-0.25, 0.10, R.y)), lerp(0.42, 1.25, smoothstep(hill - 0.03, hill + 0.03, R.y)), bright);
                if (kind == 2.0) ao = lerp(ao, 1.0, 0.6);
                col += env * F * ao * lerp(0.75, 1.3, bright);
                // The shine left in the paint: a tighter lobe over the dull one.
                [branch] if (coat > 0.05)
                {
                    float c2 = 0.0040, cd = ndh * ndh * (c2 - 1.0) + 1.0, cF = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
                    float3 cEnv = GlossyEnvironmentReflection(R, 0.25, 1.0) * lerp(0.30, 1.0, smoothstep(-0.20, 0.08, R.y));
                    cEnv = lerp(dot(cEnv, float3(0.3, 0.59, 0.11)).xxx, cEnv, 0.55);   // the probe is bluer than old enamel shows
                    col += coat * cF * ao * (min(c2 / (3.14159 * cd * cd + 1e-5) * 0.25, 3.0) * ndl * sun * L.color + cEnv);
                }
                col += glow;
                return half4(Haze(col, p), 1);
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
            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; };
            float4 vertShadow(Attributes v) : SV_POSITION
            {
                float3 wp = TransformObjectToWorld(v.positionOS.xyz);
                float3 wn = TransformObjectToWorldNormal(v.normalOS);
                float4 cs = TransformWorldToHClip(ApplyShadowBias(wp, wn, _LightDirection));
                #if UNITY_REVERSED_Z
                    cs.z = min(cs.z, UNITY_NEAR_CLIP_VALUE);
                #else
                    cs.z = max(cs.z, UNITY_NEAR_CLIP_VALUE);
                #endif
                return cs;
            }
            half4 fragShadow() : SV_Target { return 0; }
            ENDHLSL
        }
    }
}
