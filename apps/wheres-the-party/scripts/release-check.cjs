// Run before any App Store build: `npm run check:release`.
// Where's the Party is a proof of concept: nothing is sold, the store name is
// not settled and the shared backend (Firebase) is not connected yet, so a
// store (release) build is refused. TestFlight playtest builds are fine.

console.error("Where's the Party is not ready for a store build: it is a proof of concept (NOTES.md). TestFlight playtest builds are fine.");
process.exit(1);
