//! Fixed-interval i32 telemetry frames. No I/O or third-party dependencies.

use std::cell::RefCell;

const MAGIC: &[u8; 4] = b"WVD1";
const MAX_SAMPLES: usize = 100_000;
const MAX_FRAME_BYTES: usize = 500_000;
const MIN_CHUNK: usize = 16;
const MAX_CHUNK: usize = 4096;

#[derive(Clone, Copy)]
enum Error {
    Limit = 1,
    Header = 2,
    Truncated = 3,
    Checksum = 4,
    Sample = 5,
    Trailing = 6,
}

type Result<T> = std::result::Result<T, Error>;

fn zigzag(value: i64) -> u64 {
    ((value << 1) ^ (value >> 63)) as u64
}

fn unzigzag(value: u64) -> i64 {
    ((value >> 1) as i64) ^ -(value as i64 & 1)
}

fn append_varint(mut value: u64, output: &mut Vec<u8>) {
    while value >= 128 {
        output.push((value as u8 & 127) | 128);
        value >>= 7;
    }
    output.push(value as u8);
}

fn crc32(input: &[u8]) -> u32 {
    let mut crc = !0_u32;
    for &byte in input {
        crc ^= u32::from(byte);
        for _ in 0..8 {
            crc = (crc >> 1) ^ (0xedb88320 & (0_u32.wrapping_sub(crc & 1)));
        }
    }
    !crc
}

fn raw_chunk(samples: &[i32]) -> Vec<u8> {
    let mut output = Vec::with_capacity(1 + 4 * samples.len());
    output.push(0);
    for &sample in samples {
        output.extend(sample.to_le_bytes());
    }
    output
}

fn delta_chunk(samples: &[i32], second_order: bool) -> Vec<u8> {
    let mut output = vec![if second_order { 2 } else { 1 }];
    output.extend(samples[0].to_le_bytes());
    let mut previous_delta = 0;
    for edge in samples.windows(2) {
        let delta = i64::from(edge[1]) - i64::from(edge[0]);
        let value = if second_order { delta - previous_delta } else { delta };
        append_varint(zigzag(value), &mut output);
        previous_delta = delta;
    }
    output
}

fn encode(input: &[u8], chunk_size: usize) -> Result<Vec<u8>> {
    if !(MIN_CHUNK..=MAX_CHUNK).contains(&chunk_size)
        || input.is_empty()
        || input.len() % 4 != 0
        || input.len() / 4 > MAX_SAMPLES
    {
        return Err(Error::Limit);
    }
    let samples: Vec<i32> = input
        .chunks_exact(4)
        .map(|entry| i32::from_le_bytes(entry.try_into().unwrap()))
        .collect();
    let mut result = Vec::new();
    result.extend(MAGIC);
    result.extend((samples.len() as u32).to_le_bytes());
    result.extend((chunk_size as u16).to_le_bytes());
    result.extend(0_u16.to_le_bytes());
    for chunk in samples.chunks(chunk_size) {
        let mut best = raw_chunk(chunk);
        for mode in [false, true] {
            let candidate = delta_chunk(chunk, mode);
            if candidate.len() < best.len() {
                best = candidate;
            }
        }
        result.extend((best.len() as u32).to_le_bytes());
        result.extend(crc32(&best).to_le_bytes());
        result.extend(best);
    }
    Ok(result)
}

struct Reader<'a> {
    remaining: &'a [u8],
}

impl<'a> Reader<'a> {
    fn take(&mut self, bytes: usize) -> Result<&'a [u8]> {
        if bytes > self.remaining.len() {
            return Err(Error::Truncated);
        }
        let (next, remaining) = self.remaining.split_at(bytes);
        self.remaining = remaining;
        Ok(next)
    }

    fn u16(&mut self) -> Result<u16> {
        Ok(u16::from_le_bytes(self.take(2)?.try_into().unwrap()))
    }

    fn u32(&mut self) -> Result<u32> {
        Ok(u32::from_le_bytes(self.take(4)?.try_into().unwrap()))
    }

    fn varint(&mut self) -> Result<i64> {
        // Two i32 deltas can differ by at most 2 * u32::MAX. Its ZigZag
        // representation takes five 7-bit digits at most.
        let mut value = 0_u64;
        for shift in [0, 7, 14, 21, 28] {
            let byte = self.take(1)?[0];
            let digit = byte & 127;
            value |= u64::from(digit) << shift;
            if byte & 128 == 0 {
                if (shift > 0 && digit == 0) || value > 4 * u64::from(u32::MAX) {
                    return Err(Error::Sample);
                }
                return Ok(unzigzag(value));
            }
        }
        Err(Error::Sample)
    }
}

fn unpack_payload(payload: &[u8], count: usize, output: &mut Vec<u8>) -> Result<()> {
    let mut reader = Reader { remaining: payload };
    let mode = reader.take(1)?[0];
    match mode {
        0 => output.extend(reader.take(4 * count)?),
        1 | 2 => {
            let first = reader.take(4)?;
            let mut sample = i64::from(i32::from_le_bytes(first.try_into().unwrap()));
            let mut previous_delta = 0;
            output.extend(first);
            for _ in 1..count {
                let difference = reader.varint()?;
                let delta = if mode == 2 {
                    previous_delta + difference
                } else {
                    difference
                };
                sample += delta;
                let next = i32::try_from(sample).map_err(|_| Error::Sample)?;
                output.extend(next.to_le_bytes());
                previous_delta = delta;
            }
        }
        _ => return Err(Error::Header),
    }
    if !reader.remaining.is_empty() {
        return Err(Error::Trailing);
    }
    Ok(())
}

fn decode(input: &[u8]) -> Result<Vec<u8>> {
    if input.len() > MAX_FRAME_BYTES {
        return Err(Error::Limit);
    }
    let mut reader = Reader { remaining: input };
    if reader.take(4)? != MAGIC {
        return Err(Error::Header);
    }
    let samples = reader.u32()? as usize;
    let size = reader.u16()? as usize;
    if !(1..=MAX_SAMPLES).contains(&samples) || !(MIN_CHUNK..=MAX_CHUNK).contains(&size) {
        return Err(Error::Limit);
    }
    if reader.u16()? != 0 {
        return Err(Error::Header);
    }
    let mut result = Vec::with_capacity(4 * samples);
    let mut remaining = samples;
    while remaining > 0 {
        let chunk_samples = size.min(remaining);
        let len = reader.u32()? as usize;
        let expected = reader.u32()?;
        if len == 0 || len > 1 + 4 * chunk_samples {
            return Err(Error::Header);
        }
        let payload = reader.take(len)?;
        if crc32(payload) != expected {
            return Err(Error::Checksum);
        }
        unpack_payload(payload, chunk_samples, &mut result)?;
        remaining -= chunk_samples;
    }
    if !reader.remaining.is_empty() {
        return Err(Error::Trailing);
    }
    Ok(result)
}

thread_local! {
    static INPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static OUTPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

// The host writes through the returned pointer between calls. No Rust borrow
// is live then. Output pointers stay valid until the next codec operation.
#[no_mangle]
pub extern "C" fn wd_input(len: u32) -> *mut u8 {
    if len == 0 || len as usize > MAX_FRAME_BYTES {
        return std::ptr::null_mut();
    }
    INPUT.with(|input| {
        let mut buffer = input.borrow_mut();
        buffer.resize(len as usize, 0);
        buffer.as_mut_ptr()
    })
}

fn process(operation: impl FnOnce(&[u8]) -> Result<Vec<u8>>) -> u32 {
    let result = INPUT.with(|input| operation(&input.borrow()));
    OUTPUT.with(|output| {
        let mut buffer = output.borrow_mut();
        match result {
            Ok(result) => {
                *buffer = result;
                0
            }
            Err(error) => {
                buffer.clear();
                error as u32
            }
        }
    })
}

#[no_mangle]
pub extern "C" fn wd_encode(chunk_size: u32) -> u32 {
    process(|input| encode(input, chunk_size as usize))
}

#[no_mangle]
pub extern "C" fn wd_decode() -> u32 {
    process(decode)
}

#[no_mangle]
pub extern "C" fn wd_output() -> *const u8 {
    OUTPUT.with(|output| output.borrow().as_ptr())
}

#[no_mangle]
pub extern "C" fn wd_output_len() -> u32 {
    OUTPUT.with(|output| output.borrow().len() as u32)
}
