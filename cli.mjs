import { open, readFile, writeFile } from 'node:fs/promises';
import { createCodec, inspectFrame, MAX_FRAME_BYTES } from './web/codec.mjs';
import { generate, MAX_TEXT_BYTES, parseColumn, sameSamples } from './web/data.mjs';

async function limited(path, size) {
  const file = await open(path);
  try {
    if (!(await file.stat()).isFile()) throw new Error('Choose a regular file.');
    const buffer = new Uint8Array(size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, null);
      if (!bytesRead) return buffer.subarray(0, offset);
      offset += bytesRead;
    }
    throw new RangeError('The input file exceeds the size limit.');
  } finally {
    await file.close();
  }
}

try {
  const [action = 'demo', first, second, third] = process.argv.slice(2);
  if ((action === 'demo' && third !== undefined)
      || (action === 'encode' && (!first || !second))
      || (action === 'decode' && (!first || !second || third !== undefined))
      || !['demo', 'encode', 'decode'].includes(action)) {
    throw new Error('Use demo [smooth|bursts|noise] [count], encode INPUT.csv OUTPUT.wvd [chunk], or decode INPUT.wvd OUTPUT.csv.');
  }
  const codec = await createCodec(readFile(new URL('./web/codec.wasm', import.meta.url)));
  if (action === 'decode') {
    const samples = codec.decode(await limited(first, MAX_FRAME_BYTES));
    await writeFile(second, 'value\n' + samples.join('\n') + '\n', { flag: 'wx' });
    console.log(JSON.stringify({ samples: samples.length }));
  } else {
    const samples = action === 'encode'
      ? parseColumn(new TextDecoder('utf-8', { fatal: true }).decode(await limited(first, MAX_TEXT_BYTES)))
      : generate(first ?? 'smooth', +(second ?? 12000), 42);
    const frame = codec.encode(samples, +(third ?? 256));
    if (!sameSamples(samples, codec.decode(frame))) throw new Error('Round-trip check failed.');
    if (action === 'encode') await writeFile(second, frame, { flag: 'wx' });
    console.log(JSON.stringify({ rawBytes: samples.length * 4, storedBytes: frame.length, ...inspectFrame(frame) }, null, 2));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
