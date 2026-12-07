import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createCodec, inspectFrame } from '../web/codec.mjs';
import { generate, parseColumn, envelope } from '../web/data.mjs';

const engine = await createCodec(readFile(new URL('../web/codec.wasm', import.meta.url)));

test('preserves extrema and bounds for every supported profile', () => {
  for (const profile of ['smooth', 'bursts', 'noise']) {
    for (const chunk of [16, 64, 256, 4096]) {
      const samples = generate(profile, 2051, 42);
      samples[0] = -2147483648;
      samples[1] = 2147483647;
      assert.deepEqual(engine.decode(engine.encode(samples, chunk)), samples);
    }
  }
  assert.deepEqual(engine.decode(engine.encode(Int32Array.of(-2147483648), 16)), Int32Array.of(-2147483648));
});

test('smooth traces are smaller while noise can use raw chunks', () => {
  const smooth = generate('smooth', 12000, 42);
  const frame = engine.encode(smooth, 256);
  assert.ok(frame.length < smooth.byteLength);
  const noise = engine.encode(generate('noise', 12000, 42), 256);
  assert.ok(inspectFrame(noise).raw > 0);
  assert.equal(inspectFrame(frame).count, 12000);
});

test('delta-of-delta is selected for a steady ramp', () => {
  const ramp = Int32Array.from({ length: 1000 }, (_, index) => index * 1000);
  const frame = engine.encode(ramp, 256);
  assert.equal(inspectFrame(frame).secondOrder, 4);
  assert.deepEqual(engine.decode(frame), ramp);
});

test('rejects truncated, invalid, damaged and trailing frame bytes', () => {
  const fixed = engine.encode(Int32Array.of(1, 2, 3, 4, 5, 6), 16);
  assert.throws(() => engine.decode(fixed.slice(0, -1)), /cut short/);
  const damaged = fixed.slice();
  damaged[damaged.length - 1] ^= 1;
  assert.throws(() => engine.decode(damaged), /checksum/);
  const badHeader = fixed.slice();
  badHeader[0] ^= 1;
  assert.throws(() => engine.decode(badHeader), /header/);
  const longer = new Uint8Array(fixed.length + 1);
  longer.set(fixed);
  assert.throws(() => engine.decode(longer), /trailing bytes/);
});

test('rejects unsupported chunk sizes and CSV values', () => {
  assert.throws(() => engine.encode(Int32Array.of(1), 15), /Unsupported/);
  assert.throws(() => engine.encode(new Int32Array(100001), 16), /Unsupported/);
  assert.deepEqual(parseColumn('\ufeffvalue\r\n42\r\n-6\r\n'), Int32Array.of(42, -6));
  assert.throws(() => parseColumn('1\n2147483648'), /32-bit/);
  assert.throws(() => parseColumn('2,3'), /32-bit/);
  assert.deepEqual(envelope(Int32Array.of(1, 12, -3, 4), 2), [{ min: 1, max: 12 }, { min: -3, max: 4 }]);
});
