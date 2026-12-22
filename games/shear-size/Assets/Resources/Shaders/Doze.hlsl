// The little movements of the sleeping face, worked out in World/Breathing.cs and shared by the
// head (Face.shader, light and shadow) and the hair along its outline (HeadFuzz.shader). They only
// move what is seen: what you bump into (World/Solids.cs) stays where it is.
#ifndef SHEARSIZE_DOZE
#define SHEARSIZE_DOZE

float4 _Breath; // y: nostril flare, 0 to 1; z: air in the lungs, 0 to 1
float4 _Doze;   // metres: x how far the lips part (below 0: pressed together), y the chin sideways, z the lips' quiver, w: 0 to 1, breath puffing the cheeks
float4 _Lids;   // left lid: x where the eyeball looks along it, y how far it lifts; right lid: z, w (metres)
float4 _Ears;   // radians: x the left ear, y the right one, z and w how far their tips lag behind
float _DozeClock; // of the lips' quiver, radians

// The skull's own frame, as in head.py: x poll to muzzle, y to the sheep's left, z up.
static const float3 HEAD_O = float3(98.0, -0.6, 2.0);
static const float3 HEAD_U = float3(0.95358, 0.0, 0.30113);
static const float3 HEAD_L = float3(-0.29655, -0.17365, 0.93909);
static const float3 HEAD_UP = float3(-0.05229, 0.98481, 0.16559);
float3 ToHead(float3 p) { p -= HEAD_O; return float3(dot(p, HEAD_U), dot(p, HEAD_L), dot(p, HEAD_UP)); }

static const float3 LID_FWD = float3(0.98713, -0.15381, -0.04372), LID_UP = float3(0.0, -0.27342, 0.96187), LID_OUT = float3(0.1599, 0.9495, 0.2699);

/// Moves a point of the head and turns its normal with it. `ear`: 0 the skull, 1 the ear.
void DozeMove(inout float3 p, inout float3 n, float ear)
{
    float3 l = ToHead(p), m = float3(l.x, abs(l.y), l.z), by = 0.0; float s = l.y < 0.0 ? -1.0 : 1.0;
    // Nostrils flare: the wing outside the slit swings out and up.
    float open = _Breath.y * 0.60 * (1.0 - smoothstep(0.2, 1.0, length((m - float3(37.6, 2.9, 7.0)) / float3(2.6, 1.7, 1.7))));
    by += float3(0.0, 0.85, 0.5) * open;
    // Each breath lifts her nose a hand or two off the chin that lies in the grass.
    by.z += 0.30 * _Breath.z * smoothstep(14.0, 36.0, m.x) * smoothstep(1.5, 6.5, m.z);
    if (m.x > 24.0)
    {
        // The mouth line, from the notch under the nose back along the cheek.
        float mouth = lerp(2.65, 4.7, saturate((36.6 - m.x) / 9.0) * saturate((36.6 - m.x) / 9.0) * 0.55 + saturate((36.6 - m.x) / 9.0) * 0.45)
            + 0.85 * saturate(1.0 - m.y / 1.6) * smoothstep(36.0, 38.0, m.x);
        float h = m.z - mouth, front = smoothstep(27.0, 36.0, m.x);
        float lower = 1.0 - smoothstep(-0.25, 0.25, h), upper = (1.0 - lower) * (1.0 - smoothstep(0.6, 2.4, h));
        by.z += front * _Doze.x * (0.80 * upper - 0.60 * lower * smoothstep(-0.2, 1.2, m.z));
        by.y += s * front * lower * _Doze.y;                                    // the whole chin goes one way
        // The quiver runs back along the lips in little waves; loose lips shake most.
        float lips = front * exp(-h * h / 2.2);
        by.y += lips * _Doze.z * sin(m.x * 2.6 + _DozeClock * 1.0 + s * 0.7);
        by.z += lips * _Doze.z * 0.6 * cos(m.x * 2.1 + _DozeClock * 1.3);
    }
    // The cheeks fill a little before the air gets out between the lips.
    float3 c = (m - float3(28.0, 5.4, 5.6)) / float3(6.0, 3.0, 3.4); float cheek = exp(-dot(c, c) * 1.5);
    by.y += 0.30 * _Doze.w * cheek;
    // Dreaming: the eyeball rolls to and fro under the closed lid, and now and then the lid twitches.
    float3 e = m - float3(15.4, 11.3, 13.0), eye = float3(dot(e, LID_FWD), dot(e, LID_UP), dot(e, LID_OUT));
    float3 turn = 0.0;
    if (dot(e, e) < 30.0)
    {
        float2 lid = s > 0.0 ? _Lids.xy : _Lids.zw;
        float2 a = (eye.xy - float2(lid.x, 0.35)) / 1.15, b = (eye.xy - float2(0.0, 0.35)) / 1.15;
        float seen = smoothstep(-3.0, -1.5, eye.z), ga = exp(-dot(a, a)), gb = exp(-dot(b, b)), on = saturate(abs(lid.x) * 4.0);
        by += LID_OUT * (0.20 * on * seen * (ga - 0.5 * gb));
        turn += (LID_FWD * a.x + LID_UP * a.y) * (0.35 * on * seen * ga);       // or the bulge would catch no light
        float over = smoothstep(-0.85, -0.55, eye.y) * (1.0 - smoothstep(0.2, 2.6, eye.y)) * saturate(1.0 - eye.x * eye.x / 6.5);
        by += LID_UP * (lid.y * over * seen);
    }
    by.y *= s; turn.y *= s;
    // The ear bends from its stalk, the tip a moment behind.
    float3 r = l - float3(5.0, 7.0 * s, 14.6); float held = smoothstep(0.45, 0.95, ear), along = saturate((length(r) - 1.2) / 11.0) * held; // where it grows out of the wool it stays
    float angle = s * ((s > 0.0 ? _Ears.x : _Ears.y) * along + (s > 0.0 ? _Ears.z : _Ears.w) * along * along), sa, ca; sincos(angle, sa, ca);
    float3 q = float3(r.x, r.y * ca - r.z * sa, r.y * sa + r.z * ca);
    by += q - r;
    p += HEAD_U * by.x + HEAD_L * by.y + HEAD_UP * by.z;
    if (ear > 0.0) { float ny = dot(n, HEAD_L), nz = dot(n, HEAD_UP); n += HEAD_L * (ny * (ca - 1.0) - nz * sa) + HEAD_UP * (ny * sa + nz * (ca - 1.0)); }
    n = normalize(n + HEAD_U * turn.x + HEAD_L * turn.y + HEAD_UP * turn.z);
}
#endif
