# WaveDelta

WaveDelta is a lossless workbench for fixed-interval, signed 32-bit sensor readings. It compares explicit little-endian raw bytes with a chunked Rust codec compiled to WebAssembly. A browser worker encodes, decodes, and checks the entire input before displaying a result. It sends no sample data to the local server.

## Run

Use Node.js 24 and Rust 1.86 or newer with the WebAssembly target installed.

```bash
rustup target add wasm32-unknown-unknown
node scripts/build.mjs
node --test
node server.mjs
```

Open [the workbench](http://127.0.0.1:8183/). Set `WAVEDELTA_RUSTC` to a portable compiler path if needed. The server serves the compiled module and UI assets. Codec runtime work happens in the browser.

## Interview demo

1. Start with the synthetic temperature profile. The smooth changes let the codec represent many differences in a single byte.
2. Switch to random signed integers. Many chunks fall back to raw values. Compare the total bytes with the baseline to see framing overhead.
3. Compare small and large chunks. Smaller chunks reset the predictor frequently. They also limit how many readings share a checksum and increase per-chunk framing costs.
4. Import a CSV with one signed integer per line and an optional `value` header, then download the frame and decode it with the CLI.

```bash
node cli.mjs demo smooth 12000
node cli.mjs encode readings.csv readings.wvd 256
node cli.mjs decode readings.wvd restored.csv
```

The CLI creates output files only if the target does not already exist. The data limit is 100,000 readings of four bytes each.

## Frame and invariants

Each frame begins with `WVD1`, a little-endian 32-bit count, a little-endian 16-bit maximum chunk size, and two zero reserved bytes. Each chunk stores a 32-bit payload length, a 32-bit CRC32, and the payload. The payload begins with a mode byte.

- **Raw** stores every sample as a four-byte signed integer.
- **Delta** stores one initial integer followed by signed differences from the previous sample.
- **Delta-of-delta** stores one initial integer and differences between successive deltas, starting from zero.
- Differences use ZigZag and variable-length byte encoding. The encoder picks the smallest of the three payloads for each chunk. Decoder bounds cap sizes and reject invalid modes, overlong integers, impossible readings, corrupt checksums, truncated payloads, and trailing bytes.

A raw fallback preserves the input exactly. The frame can exceed the raw baseline because it carries the chunk sizes, modes and checksums. CRC32 detects accidental corruption. The format omits timestamps, compression dictionaries, and a seek index. It targets evenly spaced sample streams with one amplitude per row. The chart keeps the minimum and maximum sample in each display bucket to show short bursts.

Timing covers a warm loaded module plus JavaScript-to-Wasm conversion and memory copies. It excludes file reads and rendering and varies by machine. Browser timing snapshots show one run at a time.

[Engineering walkthrough](ENGINEERING.md) covers a reproducible comparison, the expected evidence, and the model boundary.
