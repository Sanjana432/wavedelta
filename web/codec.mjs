const ERRORS = new Map([
  [1, 'Unsupported sample count, chunk size, or frame size.'],
  [2, 'Unsupported or invalid frame header.'],
  [3, 'The frame was cut short.'],
  [4, 'A chunk failed its checksum.'],
  [5, 'A chunk contains an invalid sample.'],
  [6, 'Unexpected trailing bytes.'],
]);
export const MAX_SAMPLES = 100_000;
export const MAX_FRAME_BYTES = 500_000;

export async function createCodec(bytes) {
  const { instance } = await WebAssembly.instantiate(await bytes);
  const codec = instance.exports;

  function transform(input, run) {
    const offset = codec.wd_input(input.length);
    if (!offset) throw new RangeError(ERRORS.get(1));
    new Uint8Array(codec.memory.buffer, offset, input.length).set(input);
    const error = run();
    if (error) throw new Error(ERRORS.get(error) || 'Codec failed.');
    return new Uint8Array(codec.memory.buffer, codec.wd_output(), codec.wd_output_len()).slice();
  }

  return {
    encode(samples, chunkSize) {
      if (!(samples instanceof Int32Array) || samples.length < 1 || samples.length > MAX_SAMPLES
          || !Number.isInteger(chunkSize) || chunkSize < 16 || chunkSize > 4096) {
        throw new RangeError(ERRORS.get(1));
      }
      const raw = new Uint8Array(samples.length * 4);
      const view = new DataView(raw.buffer);
      for (let index = 0; index < samples.length; index++) view.setInt32(index * 4, samples[index], true);
      return transform(raw, () => codec.wd_encode(chunkSize));
    },
    decode(frame) {
      if (!(frame instanceof Uint8Array) || frame.length > MAX_FRAME_BYTES) {
        throw new RangeError(ERRORS.get(1));
      }
      const raw = transform(frame, codec.wd_decode);
      const result = new Int32Array(raw.length / 4);
      const view = new DataView(raw.buffer);
      for (let index = 0; index < result.length; index++) result[index] = view.getInt32(index * 4, true);
      return result;
    },
  };
}

export function inspectFrame(frame) {
  // Called on a frame encoded by the module or already validated by decode.
  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  const count = view.getUint32(4, true);
  const chunkSize = view.getUint16(8, true);
  const totals = [0, 0, 0];
  let maxStored = 0;
  let start = 12;
  for (let index = 0; index < count; index += chunkSize) {
    const length = view.getUint32(start, true);
    totals[view.getUint8(start + 8)] += 1;
    maxStored = Math.max(maxStored, 8 + length);
    start += 8 + length;
  }
  return { count, chunkSize, raw: totals[0], delta: totals[1], secondOrder: totals[2], maxStored };
}
