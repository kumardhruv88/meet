/**
 * Commit-reveal for fair randomness (docs/10 §2): the server publishes
 * `sha256(seed)` when a game starts and reveals the seed when it ends, so
 * anyone can check that every roll and shuffle came from that seed.
 */

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** 256 bits from the platform CSPRNG, hex-encoded. */
export function newSeed(): string {
  return hex(crypto.getRandomValues(new Uint8Array(32)));
}

export async function commitSeed(seed: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seed));
  return hex(new Uint8Array(digest));
}

export async function verifySeed(seed: string, commitment: string): Promise<boolean> {
  return (await commitSeed(seed)) === commitment.toLowerCase();
}
