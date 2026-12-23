// The one look of uncut fleece, near and far: used by the cuttable wool, the far body,
// the outline fringe and the wool on the head, so they cannot drift apart.
// Needs Core.hlsl and Lighting.hlsl. Textures: tools/blender/fleece.py.
#ifndef SHEARSIZE_FLEECE
#define SHEARSIZE_FLEECE

float4 _FleeceTipG, _FleeceDeepG, _FleeceCutG; // linear colours, set by WorldBuilder from the Fleece material
TEXTURE2D(_FleeceLocks); SAMPLER(sampler_FleeceLocks); // RG slope, B height, A tone
TEXTURE2D(_FleeceShade); SAMPLER(sampler_FleeceShade); // hollows between the big lumps, baked over the whole sheep
float4 _FleeceShadeRect; // x0, z0, 1/width, 1/depth

// What is left on a nearly finished part shines gold, so it can be found from across the farm (Leftovers.cs).
// Shorn skin is nearly white, so added light would be lost on it: the wool is tinted, with a soft halo on
// the bare ground round it, slowly swelling and fading. Close by only its rim shines, and it stays wool.
// 0.5 m cells. R: how strongly the part glows, G: the halo, already blurred.
TEXTURE2D(_WoolGlow); SAMPLER(sampler_WoolGlow);
float4 _WoolGlowRect; // x0, z0, 1/width, 1/depth
float2 WoolGlowAt(float3 p) { return SAMPLE_TEXTURE2D_LOD(_WoolGlow, sampler_WoolGlow, (p.xz - _WoolGlowRect.xy) * _WoolGlowRect.zw, 0).rg; }
// `grain`: 0 in the partings between the locks, 1 on their tips. The light comes from inside the wool: it is amber down there and
// gold on the tips, so a tuft of a few pixels is still wool and not a patch of paint.
float3 FleeceGlow(float3 col, float3 p, float left, float3 n, float3 V, float2 g, float grain)
{
    [branch] if (g.r + g.g <= 0.0) return col;
    float dist = distance(p, _WorldSpaceCameraPos), away = smoothstep(7.0, 40.0, dist), edge = 1.0 - saturate(dot(n, V));
    float halo = g.g * g.g * (3.0 - 2.0 * g.g), on = g.r * left, breath = 0.84 + 0.16 * sin(_Time.y * 2.2), tip = smoothstep(0.15, 0.85, grain);
    // Close by the wool keeps its colour, texture and shading under a thin warmth like lamplight. The outline is what shines: the
    // strip where the wool runs out, the edges of the locks, and the skin round the foot, wider where a tuft is only a few pixels.
    float seam = g.r * 4.0 * left * (1.0 - left), round = halo * lerp(0.65 * halo, 0.50, smoothstep(5.0, 14.0, dist)) * (1.0 - on);
    float3 warm = col * lerp(1.0, float3(1.06, 0.77, 0.40) * lerp(0.80, 1.12, tip), 0.85 * on * breath) * lerp(1.0, float3(1.03, 0.80, 0.60), round * breath);
    float shine = saturate(seam + 0.45 * on * edge * edge) * breath * lerp(0.45, 1.0, tip);
    warm = lerp(warm, col * float3(1.0, 0.56, 0.17) + float3(0.20, 0.080, 0.008) * tip, 0.60 * shine);
    // From afar what is left is a patch of colour, with its halo.
    float3 gold = col * lerp(float3(0.80, 0.27, 0.02), float3(1.12, 0.56, 0.10), tip) + float3(0.24, 0.10, 0.008) * (0.9 + edge * edge) * lerp(0.35, 1.25, tip);
    float3 lamp = col * lerp(1.0, float3(1.04, 0.72, 0.46), halo * 0.75 * breath); // on the skin only a warm light, not paint
    return lerp(warm, lerp(lamp, gold, on * breath * 0.95), away);
}

// Wool this close to the eye fades out in a fine dither, so the inside of the fleece never fills the
// view. The player is kept out of it (PlayerController); this is for whatever slips through.
void FadeByEye(float3 p, float2 pixel) { clip(distance(p, _WorldSpaceCameraPos) - lerp(0.35, 0.60, InterleavedGradientNoise(pixel, 0))); }

// Where the wool lay on the grass, nothing is left of it once it is gone down to the ground: the skin ends in an uneven
// line a few cm up, not in the squares of the map. `skin`: metres above the ground; `wool`: metres left on it.
void EndAtGrass(float3 p, float skin, float wool)
{
    [branch] if (skin < 0.09 && wool < 0.002) clip(skin - 0.02 - 0.06 * FleeceNoise3(p * 7.0));
}

// Metres to the line where the leg's wool ends on the hair of the hoof (HoofWool.cs), on the skin (x) and on the
// uncut fleece (y); 9 away from there.
TEXTURE2D(_HoofHair); SAMPLER(sampler_HoofHair);
float4 _HoofHairRect; // x0, z0, 1/width, 1/depth
float2 HoofHair(float3 p)
{
    float2 uv = (p.xz - _HoofHairRect.xy) * _HoofHairRect.zw, e = abs(uv - 0.5);
    [branch] if (max(e.x, e.y) >= 0.49 || _HoofHairRect.z <= 0.0) return 9.0;
    return SAMPLE_TEXTURE2D_LOD(_HoofHair, sampler_HoofHair, uv, 0).rg * 2.55;
}
// The dark hair of the leg grows up between the wool, thinning out over `band` metres from `most` of it at the line.
// Colours `albedo` with it and returns how much hair there is, 0 none, 1 all. Hairs lie along the leg and taper: toward its tip
// each lets more and more of the skin's colour through, so none of them ends in a dab.
#define HOOF_HAIR float3(0.0110, 0.0100, 0.0105)
float HairAmong(float3 p, float to, float band, float most, float dist, inout float3 albedo)
{
    float patchy = FleeceNoise3(p * 1.7 + 4.0) * 0.6 + FleeceNoise3(p * 5.1) * 0.4 - 0.5;
    float run = to / band, share = most * (1.0 - smoothstep(0.0, 1.0, run + patchy * 0.55 * saturate(run * 2.0 + 0.25)));
    const float3 lie = float3(0.93, -0.355, -0.097);
    float3 q = p - float3(111, 2, 45); q -= lie * dot(q, lie) * 0.955;
    // Two sizes of strand, each only while a pixel can hold it; then the average of them all.
    float fine = 1.0 - smoothstep(2.5, 6.0, dist), hairs = lerp(FleeceNoise3(q * 34.0), FleeceNoise3(q * lerp(62.0, 85.0, fine)), lerp(0.48, 0.62, fine));
    float soft = lerp(0.20, 0.62, smoothstep(3.0, 16.0, dist));
    float one = smoothstep(-soft, soft, (share - 0.5) * 1.35 - (hairs - 0.5) * 1.3) * smoothstep(0.0, 0.22, share);
    one = lerp(share, one, 1.0 - smoothstep(14.0, 45.0, dist)) * 0.98;
    float tip = 1.0 - smoothstep(0.12, 0.95, share * lerp(0.55, 1.15, one));
    albedo = lerp(albedo, lerp(HOOF_HAIR, albedo * float3(0.46, 0.39, 0.37), tip * 0.95), one);
    return one;
}

#define FLEECE_TILE 0.64 // metres of wool in one tile of locks, close up

struct FleeceDetail
{
    float3 slope; // world-space gradient of the detail height
    float height; // 0 between locks, 1 on top
    float tone;   // -1..1, per lock and along the fibres
};

// Sharp triplanar weights: locks hang down steep sides instead of smearing.
float3 FleeceWeights(float3 n)
{
    float3 w = n * n; w *= w;
    return w / (w.x + w.y + w.z);
}

// One plane is enough almost everywhere, so the others are sampled only where they count.
// Explicit gradients keep that legal inside a branch. `steep`: the slope that 0..1 in the texture covers.
FleeceDetail FleecePlanes(TEXTURE2D_PARAM(tex, smp), float3 p, float3 dx, float3 dy, float3 w, float tile, float steep)
{
    float3 q = p / tile; dx /= tile; dy /= tile;
    w = max(w - 0.06, 0.0); w /= w.x + w.y + w.z;
    float4 t; float2 s;
    FleeceDetail d = (FleeceDetail)0;
    [branch] if (w.y > 0.0)
    {
        t = SAMPLE_TEXTURE2D_GRAD(tex, smp, q.xz, dx.xz, dy.xz); s = (t.rg - 0.5) * steep * w.y;
        d.slope += float3(s.x, 0, s.y); d.height += t.b * w.y; d.tone += t.a * w.y;
    }
    [branch] if (w.x > 0.0)
    {
        t = SAMPLE_TEXTURE2D_GRAD(tex, smp, q.zy + 0.37, dx.zy, dy.zy); s = (t.rg - 0.5) * steep * w.x;
        d.slope += float3(0, s.y, s.x); d.height += t.b * w.x; d.tone += t.a * w.x;
    }
    [branch] if (w.z > 0.0)
    {
        t = SAMPLE_TEXTURE2D_GRAD(tex, smp, q.xy + 0.71, dx.xy, dy.xy); s = (t.rg - 0.5) * steep * w.z;
        d.slope += float3(s.x, s.y, 0); d.height += t.b * w.z; d.tone += t.a * w.z;
    }
    d.tone = d.tone * 2.0 - 1.0;
    return d;
}
FleeceDetail FleeceSample(float3 p, float3 dx, float3 dy, float3 w, float tile)
{
    return FleecePlanes(TEXTURE2D_ARGS(_FleeceLocks, sampler_FleeceLocks), p, dx, dy, w, tile, 5.0);
}

float FleeceShade(float3 p)
{
    return SAMPLE_TEXTURE2D_LOD(_FleeceShade, sampler_FleeceShade, (p.xz - _FleeceShadeRect.xy) * _FleeceShadeRect.zw, 0).r;
}

// The locks where there are no shells: the same pattern, given depth by looking a little way
// down between the locks, and swelling with distance so a clump never shrinks to grain.
#define FLEECE_FAR_TILE 1.7
FleeceDetail FleeceDeep(float3 p, float3 dx, float3 dy, float3 w, float3 n, float3 V, float tile, float depth)
{
    float3 along = (V - n * dot(n, V)) / max(dot(n, V), 0.35);
    float h = FleeceSample(p, dx, dy, w, tile).height;
    return FleeceSample(p - along * (1.0 - h) * depth, dx, dy, w, tile);
}
FleeceDetail FleeceLocks(float3 p, float3 dx, float3 dy, float3 w, float3 n, float3 V, float dist, float4 slow)
{
    float c = smoothstep(5.0, 16.0, dist);
    FleeceDetail a = (FleeceDetail)0, b = (FleeceDetail)0;
    [branch] if (c < 1.0) a = FleeceDeep(p, dx, dy, w, n, V, FLEECE_TILE, 0.05);
    [branch] if (c > 0.0) b = FleeceDeep(p + 0.29 + slow.xyz * 0.6, dx, dy, w, n, V, FLEECE_FAR_TILE, 0.11);
    a.slope = lerp(a.slope, b.slope, c); a.height = lerp(a.height, b.height, c); a.tone = lerp(a.tone, b.tone, c);
    return a;
}

// The two things about the fleece that change only over metres. The vertex shaders work them out,
// since a pixel's share of five noises cost more than the rest of the wool. `slow` below is this:
// xyz how far the tufts are pushed about (up to 2 m, so the tile never lines up in rows), w the broad patches.
float4 FleeceSlow(float3 p)
{
    return float4((float3(FleeceNoise3(p * 0.11), FleeceNoise3(p * 0.11 + 31.0), FleeceNoise3(p * 0.11 + 67.0)) - 0.5) * 4.0,
        FleeceNoise3(p * 0.45 + 3.0) * 0.4 + FleeceNoise3(p * 0.13 + 9.0) * 0.6);
}

// Bends the normal over locks and tufts of locks (the clumps are in the mesh). `locks` is the
// close-up sample (the caller has it already for the shells). Returns how open each
// point is to the light, 0..1; tone gets the uneven brightness.
float FleeceSurface(float3 p, float3 dx, float3 dy, inout float3 n, float dist, float3 w, FleeceDetail locks, float4 slow, out float tone)
{
    float3 q = p + slow.xyz;
    FleeceDetail tufts = FleeceSample(q + 0.13, dx * 1.6, dy * 1.6, w, 3.1);
    float near = 1.0 - smoothstep(24.0, 60.0, dist), away = smoothstep(1.3, 3.6, dist) * near;
    float mid = 1.0 - 0.6 * smoothstep(60.0, 220.0, dist);
    float3 g = locks.slope * lerp(0.26, 0.32, away) * near + tufts.slope * lerp(0.58, 0.24, away) * mid; // big swirls alone look like stucco
    g -= n * dot(g, n);
    n = normalize(n - g);
    float open = lerp(1.0, lerp(0.79, 1.05, smoothstep(0.10, 0.80, locks.height)), near * 0.9);
    open *= lerp(1.0, lerp(0.84, 1.07, smoothstep(0.15, 0.75, locks.height)), away); // dark partings, bright tips: any harder and it is pebbledash
    open *= lerp(lerp(0.74, 0.86, away), 1.10, smoothstep(0.15, 0.80, tufts.height));
    tone = locks.tone * 0.16 * near + tufts.tone * 0.10 * mid;
    return open;
}

// Weathered wool: broad dingy patches, a little uneven from lock to lock.
float3 FleeceColor(float4 slow, float tone)
{
    float stain = 0.10 + 0.45 * smoothstep(0.25, 0.85, slow.w);
    return lerp(_FleeceTipG.rgb, _FleeceDeepG.rgb, stain) * (1.0 + tone);
}

// Fresh-cut wool and bare skin are bright: a long soft shoulder keeps the hairs, folds and blotches in full sun and
// still leaves the shade alone, all of it under the bloom. The wool settles at a clean cream, much lighter than any uncut wool, the skin at a paler, pinker one.
float3 FleeceCream(float3 col, float fresh, float bare)
{
    float3 tint = lerp(float3(1.0, 0.925, 0.80), float3(1.0, 0.91, 0.85), bare), x = col * lerp(1.18, 1.08, bare) / tint;
    return lerp(col, x / (1.0 + 0.50 * x) * tint, fresh);
}
// The evening sun is yellow; on wool this white it would look like sand, so it is taken half way back to white.
float3 ShornSun(float3 sun, float fresh, float bare)
{
    return lerp(sun, dot(sun, float3(0.3, 0.59, 0.11)) * float3(1.08, 0.98, 0.91), fresh * lerp(0.25, 0.45, bare));
}

// What the shade puts on wool. The sky is blue and the meadow green, and taken as they come they paint a grey wash on one side of
// every lock and an olive one on the other: inside a fleece the light has been from fibre to fibre, and is mostly the wool's own warm grey.
float3 FleeceAmbient(float3 n)
{
    float3 a = SampleSH(n);
    return lerp(dot(a, float3(0.3, 0.59, 0.11)) * float3(1.14, 1.06, 0.94), a, 0.30);
}

// Light in wool: it wraps round, glows at the edge that faces the sun, and shines
// through when the sun is behind it. `open` darkens hollows, sun and sky alike.
float3 FleeceLit(float3 albedo, float3 n, float3 V, float3 lightDir, float3 light, float3 ambient, float open)
{
    float ndl = dot(n, lightDir);
    float wrapped = saturate((ndl + 0.45) / 1.45); wrapped *= lerp(wrapped, 1.0, 0.55);
    float edge = 1.0 - saturate(dot(n, V));
    float rim = edge * edge * edge * saturate(ndl * 0.6 + 0.5);
    float back = pow(saturate(dot(V, -lightDir)), 3.0) * edge * 0.5;
    float3 col = albedo * (light * wrapped + ambient) * 0.42 * open;
    return col + albedo * light * float3(1.08, 0.96, 0.78) * (rim * 0.34 + back * 0.4) * lerp(0.5, 1.0, open);
}

// Shorn to the skin: short pale stubble lying the way the comb went, pale skin between the hairs, over metres soft
// folds and the tracks of the comb (each lies the other way and takes the light differently), and over the whole sheep
// the form of what lies under the skin: bones, muscles, tendons and folds (World/SkinForm.cs). Used by the fine grid and
// the far body alike. Textures: tools/blender/shornskin.py; the form is baked by WorldBuilder.
TEXTURE2D(_ShornSkin); SAMPLER(sampler_ShornSkin);    // RG slope, B how much the stubble hides, A tone
TEXTURE2D(_ShornBroad); SAMPLER(sampler_ShornBroad);  // RG slope, B how pink, A which way the stubble lies
TEXTURE2D(_ShornForm);                                // RG slope of the form, B open to the light, A how it is dappled
float4 _ShornFormRect; // x0, z0, 1/width, 1/depth
#define SHORN_TILE 0.7
#define SHORN_BROAD 11.0
#define SHORN_COVER 0.80                              // the mean of the stubble's B: what is left of it from afar
#define SHORN_FLUSHED 0.37                            // the mean of the broad texture's B
#define SHORN_HAIR float3(0.93, 0.90, 0.86)
#define SHORN_PINK float3(0.90, 0.72, 0.66)
#define SHORN_FLUSH float3(0.84, 0.60, 0.54)
#define SHORN_STEEP 3.2                               // twice SkinForm.Steepest
struct Shorn { float3 albedo; float3 slope; float open; float stubble; };

Shorn ShornSkin(float3 p, float3 dx, float3 dy, float3 w, float3 n, float3 V, float3 L, float dist, float4 slow)
{
    float3 q = p + slow.xyz * 0.22; // the tracks bend a little, and no two tiles are alike
    // The tracks of the comb are for the eye close by. From afar, side by side over the whole of her, they are ripples in sand.
    FleeceDetail far; far.slope = 0.0; far.height = SHORN_FLUSHED; far.tone = 0.0;
    float combed = 1.0 - smoothstep(7.0, 15.0, dist);
    [branch] if (combed > 0.0)
    {
        far = FleecePlanes(TEXTURE2D_ARGS(_ShornBroad, sampler_ShornBroad), q, dx, dy, w, SHORN_BROAD, 1.0);
        far.slope *= combed; far.height = lerp(SHORN_FLUSHED, far.height, combed); far.tone *= combed;
    }
    float4 form = SAMPLE_TEXTURE2D_LOD(_ShornForm, sampler_LinearClamp, (p.xz - _ShornFormRect.xy) * _ShornFormRect.zw, 0);
    FleeceDetail hair; hair.slope = 0.0; hair.height = SHORN_COVER; hair.tone = 0.0;
    float fine = 1.0 - smoothstep(7.0, 14.0, dist); // further off its rows are a weave, like canvas
    [branch] if (fine > 0.0)
    {
        // Swelling with distance, as the locks do, so it is still stubble from 8 m and never a grain of sand.
        float grown = smoothstep(2.5, 4.5, dist);
        [branch] if (grown < 1.0) hair = FleecePlanes(TEXTURE2D_ARGS(_ShornSkin, sampler_ShornSkin), q, dx, dy, w, SHORN_TILE, 5.0);
        [branch] if (grown > 0.0)
        {
            FleeceDetail big = FleecePlanes(TEXTURE2D_ARGS(_ShornSkin, sampler_ShornSkin), q + 0.31, dx, dy, w, SHORN_TILE * 2.1, 5.0);
            hair.slope = lerp(hair.slope, big.slope, grown); hair.height = lerp(hair.height, big.height, grown); hair.tone = lerp(hair.tone, big.tone, grown);
        }
        hair.height = lerp(SHORN_COVER, hair.height, fine);
    }
    Shorn s;
    s.stubble = hair.height;
    float dapple = form.a * 2.0 - 1.0, pink = saturate(far.height + 0.34 * dapple);
    float3 skin = lerp(SHORN_PINK, SHORN_FLUSH, pink * pink);
    // From afar she has to read as an animal: the bones and muscles stand out more, and more of the pink shows through.
    float afar = smoothstep(12.0, 45.0, dist), up = 0.90 + (form.b - 0.90) * lerp(1.0, 1.45, afar);
    s.albedo = lerp(skin, SHORN_HAIR, saturate((hair.height - 0.08 - 0.16 * afar) * (1.26 - 0.98 * pink))) * (1.0 + 0.30 * hair.tone * fine);
    s.albedo *= 1.0 + min(dapple, 0.0) * float3(0.10, 0.085, 0.07); // where it is not flushed it is greyer
    // In a fold the light has been through skin more than once: it goes warm before it goes dark.
    s.albedo *= lerp(float3(0.84, 0.70, 0.71), 1.0, smoothstep(0.20, 0.88, up));
    // The relief is of heights over the ground, so on a steep side it leans the skin less, though the ribs still show there.
    float2 lean = (form.rg - 0.5) * SHORN_STEEP * lerp(n.y, 1.0, 0.45 * afar) * lerp(1.0, 1.6, afar);
    s.slope = far.slope * 0.85 + hair.slope * 0.60 * fine + float3(lean.x, 0.0, lean.y);
    float turned = 0.6 + 0.4 * abs(V.x + L.x); // stubble lying toward you is darker than stubble lying away
    s.open = lerp(1.0, lerp(0.80, 1.08, hair.height), fine) * (0.30 + 0.78 * max(up, 0.0)) * (1.0 + turned * 0.15 * far.tone);
    return s;
}

// The light on cut wool and bare skin: in the sun it bounces about inside a cut, warm off the wool; in the shade
// there is only the sky, and that is blue. `sun` is what gets there, after the shadows and the clouds; `full` before.
float3 ShornAmbient(float3 ambient, float3 sun, float3 full, float fresh, float bare)
{
    float lit = saturate(sun.g / max(full.g, 0.001)), sky = dot(ambient, float3(0.3, 0.59, 0.11));
    float3 warm = sky * lerp(float3(1.44, 1.29, 1.10), float3(1.20, 1.10, 1.00), bare) + sun * 0.16;
    float3 cool = sky * lerp(float3(1.20, 1.16, 1.10), float3(0.90, 0.95, 1.06), bare);
    return lerp(ambient, lerp(cool, warm, lit), fresh);
}
// How far down to the skin a cut is, by the wool left in metres. What stands on it is clean fleece.
float ShornBare(float wool) { return 1.0 - smoothstep(0.03, 0.11, wool); }
#endif
