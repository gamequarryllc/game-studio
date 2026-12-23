// Where the far body stands: shared by FleeceFar and FleeceFringe.
#ifndef SHEARSIZE_FLEECE_BODY
#define SHEARSIZE_FLEECE_BODY
// The moving fine grid draws inside this rect; the far body steps aside there.
float4 _WoolWindow;
// 0.5 m cells over the whole sheep (WoolField). R: share of the wool shorn off, G: share of the ground cut at all.
TEXTURE2D(_WoolShornMap); SAMPLER(sampler_WoolShornMap);
float4 _WoolShornRect; // x0, z0, 1/width, 1/depth
float2 ShornAt(float3 wp)
{
    return SAMPLE_TEXTURE2D_LOD(_WoolShornMap, sampler_WoolShornMap, (wp.xz - _WoolShornRect.xy) * _WoolShornRect.zw, 0).rg;
}
// What is left standing in shorn ground ends in uneven tufts, never in the straight edge of a cell or of a cutter's bar:
// near the edge the wool is looked up a little to one side, this way and that (-1..1). Only the picture: the wool itself
// is counted and cut where it is.
float2 Frayed(float2 p)
{
    float2 a = p * float2(8.3, 9.1);
    a += 1.6 * sin(a.yx * 0.37 + float2(1.3, 4.1));
    return 0.55 * sin(a.yx) + 0.45 * sin(a * 2.61 + 1.9 * sin(a.yx * 0.71));
}
// How far inside the window a point is (negative outside).
float Inside(float2 p) { float2 a = min(p - _WoolWindow.xy, _WoolWindow.zw - p); return min(a.x, a.y); }
float4 _Breath; // x: rise of the ribcage in metres (Breathing.cs)
// Mirrors Breathing.Lift: nothing at the fine grid, which stays still, full 30 m away from it.
float BreathLift(float3 wp, float outside)
{
    float2 d = (wp.xz - float2(15.0, 0.0)) / float2(50.0, 45.0);
    return _Breath.x * smoothstep(0.0, 30.0, outside) * exp(-dot(d, d)) * saturate(wp.y / 12.0);
}
// The same for the far body, whose map has cells of half a metre.
float3 Tattered(float3 wp) { wp.xz += 0.24 * Frayed(wp.xz * 0.45); return wp; }
// The far body sinks by the shorn share of its wool and rises with the breath.
float3 OnBody(float3 wp, float wool)
{
    float2 o = max(max(_WoolWindow.xy - wp.xz, wp.xz - _WoolWindow.zw), 0.0);
    wp.y += BreathLift(wp, length(o)) - wool * ShornAt(Tattered(wp)).r;
    return wp;
}
#endif
