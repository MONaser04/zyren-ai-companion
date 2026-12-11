/**
 * Packed 1-Bit Binary-Quantized Vector Engine
 * - 1024-dim float vector -> 128 bytes/fact (32x compression vs float32)
 * - 2,000 facts/shard = 256 KB << 2,000,000-byte Cloudflare D1 row/BLOB hard ceiling
 * - V8 32-bit XOR + SWAR popcount scans 2,000 vectors in <0.5ms CPU!
 */

export const MAX_FACTS_PER_SHARD = 2000;

export function bytesPerVector(dimensions: number): number {
  return Math.ceil(dimensions / 8);
}

/** Quantize a dense embedding vector to 1-bit sign bits packed into Uint8Array. */
export function quantizeToBinary(vec: Float32Array | number[]): Uint8Array<ArrayBuffer> {
  const bytesLen = bytesPerVector(vec.length);
  const packed = new Uint8Array(new ArrayBuffer(bytesLen));
  for (let i = 0; i < vec.length; i++) {
    if (vec[i] > 0) {
      packed[i >>> 3] |= 1 << (i & 7);
    }
  }
  return packed;
}

/** Fast 32-bit SWAR popcount (Hamming weight). */
function popcount32(x: number): number {
  let v = x - ((x >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/** Precomputed 8-bit popcount table for tail bytes (if dim % 32 !== 0). */
const POPCNT8 = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  let c = 0;
  let x = i;
  while (x) {
    c += x & 1;
    x >>>= 1;
  }
  POPCNT8[i] = c;
}

/** Compute Hamming distance between a query binary vector and vector #index inside a packed shard blob. */
export function hammingDistanceAt(
  queryBits: Uint8Array,
  shardBlob: Uint8Array,
  vecIndex: number,
  strideBytes: number
): number {
  const baseOffset = vecIndex * strideBytes;
  let dist = 0;
  let i = 0;

  // Process 4 bytes at a time via bitwise word assembly (avoids DataView/alignment pitfalls)
  const limit4 = strideBytes - 3;
  for (; i < limit4; i += 4) {
    const qWord =
      queryBits[i] |
      (queryBits[i + 1] << 8) |
      (queryBits[i + 2] << 16) |
      (queryBits[i + 3] << 24);
    const sWord =
      shardBlob[baseOffset + i] |
      (shardBlob[baseOffset + i + 1] << 8) |
      (shardBlob[baseOffset + i + 2] << 16) |
      (shardBlob[baseOffset + i + 3] << 24);
    dist += popcount32((qWord ^ sWord) >>> 0);
  }

  for (; i < strideBytes; i++) {
    dist += POPCNT8[queryBits[i] ^ shardBlob[baseOffset + i]];
  }
  return dist;
}

export interface HammingHit {
  factId: string;
  similarity: number; // Normalized [0, 1] where 1.0 = identical sign bits
  distance: number;
}

/** Scan one or more packed binary shards and return top-K closest fact IDs. */
export function searchBinaryShards(
  queryVec: Float32Array | number[],
  shards: Array<{ embedDim: number; factIds: string[]; bqBlob: Uint8Array }>,
  topK = 15,
  allowedFactIds?: Set<string>
): HammingHit[] {
  const queryBits = quantizeToBinary(queryVec);
  const hits: HammingHit[] = [];

  for (const shard of shards) {
    if (shard.embedDim !== queryVec.length) continue;
    const stride = bytesPerVector(shard.embedDim);
    const count = Math.min(shard.factIds.length, Math.floor(shard.bqBlob.byteLength / stride));
    for (let idx = 0; idx < count; idx++) {
      const factId = shard.factIds[idx];
      if (allowedFactIds && !allowedFactIds.has(factId)) continue;
      const dist = hammingDistanceAt(queryBits, shard.bqBlob, idx, stride);
      const similarity = 1 - dist / shard.embedDim;
      hits.push({ factId, similarity, distance: dist });
    }
  }

  hits.sort((a, b) => b.similarity - a.similarity);
  return hits.slice(0, topK);
}

/** Append one binary vector to an existing packed blob (or create a fresh one). */
export function appendBinaryVector(
  existingBlob: Uint8Array,
  newBits: Uint8Array
): Uint8Array<ArrayBuffer> {
  const next = new Uint8Array(new ArrayBuffer(existingBlob.byteLength + newBits.byteLength));
  next.set(existingBlob, 0);
  next.set(newBits, existingBlob.byteLength);
  return next;
}
