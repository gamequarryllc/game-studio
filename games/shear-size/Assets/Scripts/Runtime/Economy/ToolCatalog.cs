namespace ShearSize.Economy
{
    public enum CutKind { Snip, Stripe }

    /// <summary>One cutting tool from the economy spec (economy-spec-v1, section 3).</summary>
    public readonly struct ToolDef
    {
        public readonly string Id;
        public readonly string Name;
        public readonly double Cost;
        public readonly CutKind Kind;
        public readonly float WidthMeters;
        public readonly float BiteMeters;
        public readonly float RatePerSecond;
        public readonly int Hopper;
        /// <summary>How fast it goes through deep wool against walking there: the machines you sit on drive.</summary>
        public readonly float Drive;

        public ToolDef(string id, string name, double cost, CutKind kind, float width, float bite, float rate, int hopper = 0, float drive = 1f)
        {
            Id = id; Name = name; Cost = cost; Kind = kind;
            WidthMeters = width; BiteMeters = bite; RatePerSecond = rate; Hopper = hopper; Drive = drive;
        }
    }

    public static class ToolCatalog
    {
        public static readonly ToolDef[] All =
        {
            new ToolDef("nail_scissors",   "Nail scissors",   0,           CutKind.Snip,   0.4f, 0.04f,  1f),
            new ToolDef("kitchen_scissors","Kitchen scissors",20,          CutKind.Snip,   0.5f, 0.10f,  4f),
            new ToolDef("hand_shears",     "Hand shears",     300,         CutKind.Snip,   0.7f, 0.13f,  10f),
            new ToolDef("clippers",        "Clippers",        4_000,       CutKind.Stripe, 0.9f, 0.35f,  80f, 600),
            new ToolDef("hedge_trimmer",   "Hedge trimmer",   80_000,      CutKind.Stripe, 2.8f, 0.7f,   420f, 6_000),
            new ToolDef("push_mower",      "Push mower",      4_000_000,   CutKind.Stripe, 4.6f, 1.1f,  1150f, 32_000),
            new ToolDef("ride_on",         "Ride-on mower",   45_000_000,  CutKind.Stripe, 6.0f, 1.25f, 1900f, 80_000, 1.25f),
            new ToolDef("sheep_combine",   "Sheep combine",   500_000_000, CutKind.Stripe, 7.0f, 1.4f,  3400f, 200_000, 1.6f),
        };
    }
}
