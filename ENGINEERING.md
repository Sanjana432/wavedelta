# Engineering walkthrough

## Reproduce the comparison

Use the [README setup](README.md) to start the bundled demo and run the checks.

Encode and decode both a periodic sensor sequence and the bundled noise sample. Compare encoded bytes and verify every decoded sample.

## Verify the result

Lossless recovery must hold for both traces. Compression ratio should reflect how much structure exists in the input and can be worse on noise.

## Explain the tradeoff

Running the codec in WebAssembly and a worker allows a responsive UI. Measure transfer and allocation costs separately when benchmarking another implementation.
