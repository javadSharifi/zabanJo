/**
 * Minimal zero-dependency NPZ (ZIP) + NPY float32 reader for Kitten TTS 2 Nano voice packs.
 * Verified against Hugging Face `voices_it.npz` (uncompressed entries, `<f4`, shape `(510, 256)`).
 * Also supports deflate-raw entries via standard DecompressionStream if available.
 */

export interface NpyFloat32Array {
  name: string;
  shape: number[];
  data: Float32Array;
}

export function parseNpyFloat32(bytes: Uint8Array, name = ''): NpyFloat32Array {
  if (bytes.length < 10) {
    throw new Error(`Invalid NPY buffer (${name}): too short`);
  }
  // Magic: 0x93 'N' 'U' 'M' 'P' 'Y'
  if (
    bytes[0] !== 0x93 ||
    bytes[1] !== 0x4e ||
    bytes[2] !== 0x55 ||
    bytes[3] !== 0x4d ||
    bytes[4] !== 0x50 ||
    bytes[5] !== 0x59
  ) {
    throw new Error(`Invalid NPY magic header (${name})`);
  }

  const major = bytes[6];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let headerLen = 0;
  let headerStart = 0;
  if (major === 1) {
    headerLen = view.getUint16(8, true);
    headerStart = 10;
  } else {
    headerLen = view.getUint32(8, true);
    headerStart = 12;
  }

  const headerEnd = headerStart + headerLen;
  if (headerEnd > bytes.length) {
    throw new Error(`Invalid NPY header length (${name})`);
  }

  const headerText = new TextDecoder('latin1').decode(bytes.subarray(headerStart, headerEnd));
  if (!headerText.includes("'<f4'") && !headerText.includes('"<f4"')) {
    throw new Error(`Unsupported NPY dtype in ${name}: ${headerText.trim()}`);
  }

  const shapeMatch = headerText.match(/'shape'\s*:\s*\(([^)]*)\)/);
  if (!shapeMatch) {
    throw new Error(`Missing NPY shape in ${name}`);
  }
  const shape = shapeMatch[1]
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => Number(s));

  const payloadLen = bytes.length - headerEnd;
  const count = Math.floor(payloadLen / 4);
  // Copy slice to guarantee 4-byte alignment for Float32Array
  const aligned = new Uint8Array(count * 4);
  aligned.set(bytes.subarray(headerEnd, headerEnd + count * 4));
  const data = new Float32Array(aligned.buffer);

  return { name, shape, data };
}

async function inflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Deflate-compressed NPZ entry requires DecompressionStream');
  }
  const safeCopy = new Uint8Array(compressed.byteLength);
  safeCopy.set(compressed);
  const stream = new Blob([safeCopy]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

/**
 * Extracts all `.npy` float32 voice arrays from an `.npz` archive keyed by lowercase voice name
 * (e.g. `francesca.npy` -> key `"francesca"`).
 */
export async function parseNpzFloat32Map(
  buffer: ArrayBuffer
): Promise<Map<string, NpyFloat32Array>> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const out = new Map<string, NpyFloat32Array>();

  let offset = 0;
  while (offset + 30 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const method = view.getUint16(offset + 8, true);
    const compSize = view.getUint32(offset + 18, true);
    const fnLen = view.getUint16(offset + 26, true);
    const exLen = view.getUint16(offset + 28, true);
    const filename = new TextDecoder('utf-8').decode(bytes.subarray(offset + 30, offset + 30 + fnLen));
    const dataStart = offset + 30 + fnLen + exLen;
    const dataEnd = dataStart + compSize;

    if (dataEnd > bytes.length) break;

    if (filename.endsWith('.npy')) {
      const slice = bytes.subarray(dataStart, dataEnd);
      const raw = method === 0 ? slice : method === 8 ? await inflateRaw(slice) : null;
      if (!raw) {
        throw new Error(`Unsupported ZIP compression method ${method} for ${filename}`);
      }
      const key = filename.replace(/\.npy$/i, '').toLowerCase();
      out.set(key, parseNpyFloat32(raw, key));
    }

    offset = dataEnd;
  }

  return out;
}
