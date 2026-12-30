/** Mulberry32: a small, fast 32-bit generator. Good for simulations, not for security. */
export function randomGenerator(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const mix = (value) => {
  let h = value >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};

/**
 * Seed for one simulated player. Hashing keeps runs with neighbouring seeds
 * independent; adding the index to the seed would make seed 42 and seed 43
 * share almost every player.
 */
export const trialSeed = (seed, index) => mix(mix(seed + 0x9e3779b9) ^ Math.imul(index + 1, 0x9e3779b1));
