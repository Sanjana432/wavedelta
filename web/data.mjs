import { MAX_SAMPLES } from './codec.mjs';

export const MAX_TEXT_BYTES = 1_400_000;
const profiles = new Set(['smooth', 'bursts', 'noise']);

export function generate(profile, count, seed) {
  if (!profiles.has(profile) || !Number.isInteger(count) || count < 1 || count > MAX_SAMPLES
      || !Number.isInteger(seed) || seed < 0 || seed > 0xffff_ffff) {
    throw new RangeError('Choose a valid profile, sample count, and seed.');
  }

  let state = seed >>> 0;
  function next() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state;
  }

  return Int32Array.from({ length: count }, (_, index) => {
    const random = next();
    if (profile === 'noise') return random | 0;
    const base = 20_000 + Math.round(1300 * Math.sin(index / 410) + 240 * Math.sin(index / 71));
    if (profile === 'bursts' && index % 1024 < 25) return base + (random % 30_000) - 15_000;
    return base + (random % 13) - 6;
  });
}

export function parseColumn(source) {
  const lines = source.replace(/^\uFEFF/, '').trimEnd().split(/\r?\n/);
  if (/^\s*value\s*$/i.test(lines[0])) lines.shift();
  if (lines.length < 1 || lines.length > MAX_SAMPLES) throw new RangeError('Use 1 to 100,000 readings.');
  return Int32Array.from(lines, (line, index) => {
    const token = line.trim();
    if (!/^-?\d{1,10}$/.test(token) || +token < -2147483648 || +token > 2147483647) {
      throw new Error('Invalid signed 32-bit reading at row ' + (index + 1) + '.');
    }
    return Number(token);
  });
}

export function sameSamples(left, right) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

export function envelope(samples, buckets = 256) {
  const count = Math.min(buckets, samples.length);
  return Array.from({ length: count }, (_, index) => {
    const start = Math.floor(index * samples.length / count);
    const end = Math.floor((index + 1) * samples.length / count);
    let min = samples[start];
    let max = min;
    for (let offset = start + 1; offset < end; offset++) {
      min = Math.min(min, samples[offset]);
      max = Math.max(max, samples[offset]);
    }
    return { min, max };
  });
}
