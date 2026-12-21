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

        public ToolDef(string id, string name, double cost, CutKind kind, float width, float bite, float rate, int hopper = 0)
        {
            Id = id; Name = name; Cost = cost; Kind = kind;
            WidthMeters = width; BiteMeters = bite; RatePerSecond = rate; Hopper = hopper;
        }
    }

    public static class ToolCatalog
    {
        public static readonly ToolDef[] All =
        {
            new ToolDef("nail_scissors",   "Nail scissors",   0,           CutKind.Snip,   0.4f, 0.04f,  1f),
            new ToolDef("kitchen_scissors","Kitchen scissors",20,          CutKind.Snip,   0.5f, 0.064f, 2.5f),
            new ToolDef("hand_shears",     "Hand shears",     300,         CutKind.Snip,   0.7f, 0.078f, 6f),
            new ToolDef("clippers",        "Clippers",        4_000,       CutKind.Stripe, 0.6f, 0.4f,   15f),
            new ToolDef("hedge_trimmer",   "Hedge trimmer",   80_000,      CutKind.Stripe, 1.6f, 0.5f,   32f),
            new ToolDef("push_mower",      "Push mower",      1_000_000,   CutKind.Stripe, 1.8f, 0.6f,   65f),
            new ToolDef("ride_on",         "Ride-on mower",   12_000_000,  CutKind.Stripe, 3.0f, 0.8f,   115f, 4_000),
            new ToolDef("sheep_combine",   "Sheep combine",   700_000_000, CutKind.Stripe, 6.0f, 1.0f,   230f, 16_000),
        };
    }
}
