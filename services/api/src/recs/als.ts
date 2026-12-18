/**
 * Recommender stage 2 (docs/19 §3.3): implicit-feedback ALS (Hu, Koren &
 * Volinsky 2008) on the user × title interaction matrix, trained nightly.
 * Pure TypeScript: no Python worker, no native modules. Each half-step solves
 * the exact k×k normal equations per row with a Cholesky factorization, using
 * the YᵀY precompute so a user costs O(k²·n_u + k³).
 */

export interface Interaction {
  user: string;
  item: string;
  /** Implicit strength (> 0): a save, a thumbs-up, a watch… summed per pair. */
  weight: number;
}

export interface AlsOptions {
  factors: number;
  iterations: number;
  /** L2 regularization. */
  lambda: number;
  /** Confidence scale: c = 1 + alpha · weight. */
  alpha: number;
  seed: number;
}

export interface AlsModel {
  factors: number;
  users: Map<string, number[]>;
  items: Map<string, number[]>;
}

export const ALS_DEFAULTS: AlsOptions = {
  factors: 16,
  iterations: 12,
  lambda: 0.1,
  alpha: 20,
  seed: 7,
};

/** docs/19 §3.3: collaborative filtering only pays off with enough people. */
export const CF_MIN_USERS = 5_000;
export const CF_MIN_INTERACTIONS = 5;

/** True once at least `minUsers` users have `minInteractions` distinct titles each. */
export function enoughData(
  interactions: readonly Interaction[],
  minUsers = CF_MIN_USERS,
  minInteractions = CF_MIN_INTERACTIONS,
): boolean {
  const perUser = new Map<string, Set<string>>();
  for (const { user, item } of interactions) {
    let items = perUser.get(user);
    if (items === undefined) perUser.set(user, (items = new Set()));
    items.add(item);
  }
  let qualified = 0;
  for (const items of perUser.values()) if (items.size >= minInteractions) qualified++;
  return qualified >= minUsers;
}

/** Small deterministic PRNG (mulberry32) so a nightly run is reproducible. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Solves A·x = b for symmetric positive-definite A (k×k, row-major) in place. */
export function choleskySolve(a: Float64Array, b: Float64Array, k: number): Float64Array {
  for (let j = 0; j < k; j++) {
    let d = a[j * k + j] ?? 0;
    for (let p = 0; p < j; p++) d -= (a[j * k + p] ?? 0) ** 2;
    const diag = Math.sqrt(Math.max(d, 1e-12));
    a[j * k + j] = diag;
    for (let i = j + 1; i < k; i++) {
      let s = a[i * k + j] ?? 0;
      for (let p = 0; p < j; p++) s -= (a[i * k + p] ?? 0) * (a[j * k + p] ?? 0);
      a[i * k + j] = s / diag;
    }
  }
  const y = new Float64Array(k);
  for (let i = 0; i < k; i++) {
    let s = b[i] ?? 0;
    for (let p = 0; p < i; p++) s -= (a[i * k + p] ?? 0) * (y[p] ?? 0);
    y[i] = s / (a[i * k + i] ?? 1);
  }
  const x = new Float64Array(k);
  for (let i = k - 1; i >= 0; i--) {
    let s = y[i] ?? 0;
    for (let p = i + 1; p < k; p++) s -= (a[p * k + i] ?? 0) * (x[p] ?? 0);
    x[i] = s / (a[i * k + i] ?? 1);
  }
  return x;
}

type Rows = { id: string; cols: number[]; conf: number[] }[];

/** One half-step: recompute every row of `target` from the fixed `fixed` factors. */
function solveSide(
  rows: Rows,
  fixed: readonly Float64Array[],
  k: number,
  lambda: number,
): Float64Array[] {
  // Gram matrix YᵀY of the fixed side, shared by every row.
  const gram = new Float64Array(k * k);
  for (const y of fixed)
    for (let i = 0; i < k; i++) {
      const yi = y[i] ?? 0;
      if (yi === 0) continue;
      for (let j = 0; j < k; j++) gram[i * k + j] = (gram[i * k + j] ?? 0) + yi * (y[j] ?? 0);
    }
  return rows.map(({ cols, conf }) => {
    const a = gram.slice();
    const b = new Float64Array(k);
    for (let n = 0; n < cols.length; n++) {
      const y = fixed[cols[n] ?? 0];
      const c = conf[n] ?? 1;
      if (y === undefined) continue;
      for (let i = 0; i < k; i++) {
        const yi = y[i] ?? 0;
        b[i] = (b[i] ?? 0) + c * yi;
        for (let j = 0; j < k; j++) a[i * k + j] = (a[i * k + j] ?? 0) + (c - 1) * yi * (y[j] ?? 0);
      }
    }
    for (let i = 0; i < k; i++) a[i * k + i] = (a[i * k + i] ?? 0) + lambda;
    return choleskySolve(a, b, k);
  });
}

/** Trains user and item factors from implicit interactions. */
export function trainAls(
  interactions: readonly Interaction[],
  options: Partial<AlsOptions> = {},
): AlsModel {
  const { factors: k, iterations, lambda, alpha, seed } = { ...ALS_DEFAULTS, ...options };
  const userIndex = new Map<string, number>();
  const itemIndex = new Map<string, number>();
  const strength = new Map<string, number>();
  for (const { user, item, weight } of interactions) {
    if (!(weight > 0)) continue;
    if (!userIndex.has(user)) userIndex.set(user, userIndex.size);
    if (!itemIndex.has(item)) itemIndex.set(item, itemIndex.size);
    const key = `${String(userIndex.get(user))}\u0000${String(itemIndex.get(item))}`;
    strength.set(key, (strength.get(key) ?? 0) + weight);
  }

  const byUser: Rows = [...userIndex.keys()].map((id) => ({ id, cols: [], conf: [] }));
  const byItem: Rows = [...itemIndex.keys()].map((id) => ({ id, cols: [], conf: [] }));
  for (const [key, w] of strength) {
    const [u, i] = key.split('\u0000').map(Number) as [number, number];
    const c = 1 + alpha * w;
    byUser[u]?.cols.push(i);
    byUser[u]?.conf.push(c);
    byItem[i]?.cols.push(u);
    byItem[i]?.conf.push(c);
  }

  const random = rng(seed);
  const init = (n: number) =>
    Array.from({ length: n }, () => Float64Array.from({ length: k }, () => (random() - 0.5) * 0.1));
  let users: Float64Array[] = init(byUser.length);
  let items: Float64Array[] = init(byItem.length);
  for (let it = 0; it < iterations; it++) {
    users = solveSide(byUser, items, k, lambda);
    items = solveSide(byItem, users, k, lambda);
  }

  const toMap = (rows: Rows, vectors: Float64Array[]) =>
    new Map(rows.map((r, n) => [r.id, Array.from(vectors[n] ?? new Float64Array(k))]));
  return { factors: k, users: toMap(byUser, users), items: toMap(byItem, items) };
}

/** Raw predicted preference x_u·y_i (0 when either side is unknown). */
export function predict(
  user: readonly number[] | undefined,
  item: readonly number[] | undefined,
): number {
  if (user === undefined || item === undefined) return 0;
  let s = 0;
  for (let i = 0; i < user.length; i++) s += (user[i] ?? 0) * (item[i] ?? 0);
  return s;
}

/**
 * The cf term of the ranking formula, in [0, 1]: the predicted preference
 * x_u·y_i (≈ 1 for titles like the ones a user picked, ≈ 0 for unrelated ones).
 */
export function cfScore(
  user: readonly number[] | undefined,
  item: readonly number[] | undefined,
): number {
  return Math.min(1, Math.max(0, predict(user, item)));
}
