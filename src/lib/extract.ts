/**
 * Picture -> main colors. Groups the pixels into up to 8 color clusters with k-means++ in Lab,
 * merges clusters that look alike, and ranks what is left by how much of the picture it covers.
 * A fixed random seed makes the same picture always give the same colors.
 */
import { deltaE2000, labDistanceSq, labToHex, rgbToLab, type Lab } from './color';

export type Swatch = {
  /** `#rrggbb`. */
  hex: string;
  lab: Lab;
  /** Fraction of the (non-transparent) picture this color covers, 0–1. */
  share: number;
};

export const EXTRACT = {
  /** Most colors returned. */
  k: 8,
  seed: 0x5eed,
  maxIterations: 24,
  /** Clusters closer than this (CIEDE2000) look like one color and are merged. */
  mergeDeltaE: 6,
  /** Pixels more transparent than this (0–255) are ignored. */
  minAlpha: 128,
} as const;

export type ExtractOptions = Partial<
  Pick<typeof EXTRACT, 'k' | 'seed' | 'maxIterations' | 'mergeDeltaE'>
>;

/** Small fast seeded random generator (mulberry32), 0 <= x < 1. */
export function seededRandom(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Cluster = { lab: Lab; weight: number };

/** Index chosen with probability proportional to `weights`. */
function pickWeighted(weights: ArrayLike<number>, total: number, rand: () => number): number {
  let r = rand() * total;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r < 0) return i;
  }
  return weights.length - 1;
}

/**
 * Main colors of an RGBA pixel buffer (as from `getImageData`), biggest area first.
 * Expects a picture already shrunk to about 100×100 (see `pixelsFromImage`).
 */
export function extractColors(rgba: ArrayLike<number>, options: ExtractOptions = {}): Swatch[] {
  const { k, seed, maxIterations, mergeDeltaE } = { ...EXTRACT, ...options };

  // 1. Identical pixels become one weighted point.
  const counts = new Map<number, number>();
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] < EXTRACT.minAlpha) continue;
    const key = (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const n = counts.size;
  if (n === 0) return [];
  const pts: Lab[] = new Array(n);
  const w = new Float64Array(n);
  let total = 0;
  let idx = 0;
  for (const [key, count] of counts) {
    pts[idx] = rgbToLab({ r: (key >> 16) & 255, g: (key >> 8) & 255, b: key & 255 });
    w[idx++] = count;
    total += count;
  }

  // 2. k-means++ seeding: each new center is picked far from the ones already chosen.
  const rand = seededRandom(seed);
  const centers: Lab[] = [pts[pickWeighted(w, total, rand)]];
  const d2 = new Float64Array(n).fill(Infinity);
  const score = new Float64Array(n);
  while (centers.length < Math.min(k, n)) {
    const last = centers[centers.length - 1];
    let sum = 0;
    for (let i = 0; i < n; i++) {
      d2[i] = Math.min(d2[i], labDistanceSq(pts[i], last));
      score[i] = w[i] * d2[i];
      sum += score[i];
    }
    if (sum === 0) break; // fewer distinct colors than k
    centers.push(pts[pickWeighted(score, sum, rand)]);
  }

  // 3. Lloyd iterations: assign each point to its nearest center, move centers to the mean.
  const assign = new Int32Array(n).fill(-1);
  for (let iter = 0; iter < maxIterations; iter++) {
    let changed = false;
    for (let i = 0; i < n; i++) {
      let best = 0;
      let bestD = Infinity;
      for (let c = 0; c < centers.length; c++) {
        const d = labDistanceSq(pts[i], centers[c]);
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      if (assign[i] !== best) {
        assign[i] = best;
        changed = true;
      }
    }
    if (!changed) break;
    const sums = centers.map(() => ({ L: 0, a: 0, b: 0, w: 0 }));
    for (let i = 0; i < n; i++) {
      const s = sums[assign[i]];
      s.L += pts[i].L * w[i];
      s.a += pts[i].a * w[i];
      s.b += pts[i].b * w[i];
      s.w += w[i];
    }
    sums.forEach((s, c) => {
      if (s.w > 0) centers[c] = { L: s.L / s.w, a: s.a / s.w, b: s.b / s.w };
    });
  }

  let clusters: Cluster[] = centers.map((lab) => ({ lab, weight: 0 }));
  for (let i = 0; i < n; i++) clusters[assign[i]].weight += w[i];
  clusters = clusters.filter((c) => c.weight > 0);

  // 4. Merge clusters that look like the same color.
  for (;;) {
    let pair: [number, number] | null = null;
    let closest: number = mergeDeltaE;
    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        const d = deltaE2000(clusters[i].lab, clusters[j].lab);
        if (d < closest) {
          closest = d;
          pair = [i, j];
        }
      }
    }
    if (!pair) break;
    const [p, q] = [clusters[pair[0]], clusters[pair[1]]];
    const weight = p.weight + q.weight;
    const mix = (x: number, y: number) => (x * p.weight + y * q.weight) / weight;
    clusters[pair[0]] = {
      lab: { L: mix(p.lab.L, q.lab.L), a: mix(p.lab.a, q.lab.a), b: mix(p.lab.b, q.lab.b) },
      weight,
    };
    clusters.splice(pair[1], 1);
  }

  // 5. Biggest area first.
  return clusters
    .sort((x, y) => y.weight - x.weight)
    .map((c) => ({ hex: labToHex(c.lab), lab: c.lab, share: c.weight / total }));
}
