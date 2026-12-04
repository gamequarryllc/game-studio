// Run before any App Store build: `npm run check:release`.
// Plaintown is a proof of concept: the owner has not decided free versus Pro
// yet, so nothing is sold and a store (release) build is refused until that
// is settled and this check is written for real. Playtest builds to
// TestFlight are not affected.

console.error('Plaintown is not ready for a store build: free versus Pro is not decided yet (NOTES.md, "Money"). TestFlight playtest builds are fine.');
process.exit(1);
