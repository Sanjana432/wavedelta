import { createCodec, inspectFrame } from './codec.mjs';
import { generate, parseColumn, sameSamples, envelope, MAX_TEXT_BYTES } from './data.mjs';

let codec;
async function wasm() {
  const response = await fetch('/codec.wasm');
  if (!response.ok) throw new Error('Build the WebAssembly codec before starting this preview.');
  return createCodec(response.arrayBuffer());
}

self.addEventListener('message', async ({ data }) => {
  const { id, profile, count, seed, chunk, file } = data;
  try {
    codec ||= wasm();
    const engine = await codec;
    if (file && file.size > MAX_TEXT_BYTES) throw new RangeError('Choose a CSV under 1.4 MB.');
    const samples = file ? parseColumn(await file.text()) : generate(profile, count, seed);
    const start = performance.now();
    const frame = engine.encode(samples, chunk);
    const encoded = performance.now();
    const restored = engine.decode(frame);
    const decoded = performance.now();
    if (!sameSamples(samples, restored)) throw new Error('Decoded values differ from the input.');
    const stats = inspectFrame(frame);
    self.postMessage({
      id, stats, rawBytes: samples.length * 4, frameBytes: frame.length,
      encodeMs: encoded - start, decodeMs: decoded - encoded, points: envelope(samples), frame,
    }, [frame.buffer]);
  } catch (error) {
    self.postMessage({ id, error: error.message });
  }
});
