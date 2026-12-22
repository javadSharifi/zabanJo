import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { encodeEnrichedV3ToCompact } from '../src/domain/compactFormat';
import { RawWordsFileV3 } from '../src/types';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function main() {
  const inputArg = process.argv[2] || 'public/data/language_words_2000_enriched_v3.json';
  const outDir = process.argv[3] || 'public/data';

  const inputPath = path.resolve(process.cwd(), inputArg);
  const rawText = fs.readFileSync(inputPath, 'utf-8');
  const rawJson = JSON.parse(rawText) as RawWordsFileV3;
  const rawBuf = Buffer.from(rawText, 'utf-8');

  const { index, packs } = encodeEnrichedV3ToCompact(rawJson);

  const packsDir = path.resolve(process.cwd(), outDir, 'packs');
  fs.mkdirSync(packsDir, { recursive: true });

  const indexText = JSON.stringify(index);
  const indexPath = path.resolve(process.cwd(), outDir, 'words-index.json');
  fs.writeFileSync(indexPath, indexText, 'utf-8');
  const indexBuf = Buffer.from(indexText, 'utf-8');

  let totalPackRaw = 0;
  let totalPackBr = 0;

  for (const [relPath, pack] of Object.entries(packs)) {
    const packText = JSON.stringify(pack);
    const fullPath = path.resolve(process.cwd(), outDir, relPath);
    fs.writeFileSync(fullPath, packText, 'utf-8');
    const buf = Buffer.from(packText, 'utf-8');
    const br = zlib.brotliCompressSync(buf);
    totalPackRaw += buf.length;
    totalPackBr += br.length;
    console.log(
      `  ${relPath}: raw ${formatBytes(buf.length)} | brotli ${formatBytes(br.length)} (${Object.keys(pack.d).length} words)`
    );
  }

  const origBr = zlib.brotliCompressSync(rawBuf);
  const indexBr = zlib.brotliCompressSync(indexBuf);
  const combinedRaw = indexBuf.length + totalPackRaw;
  const combinedBr = indexBr.length + totalPackBr;

  console.log('\n=== Compact v4 Summary ===');
  console.log(`Original v3 : raw ${formatBytes(rawBuf.length)} | brotli ${formatBytes(origBr.length)}`);
  console.log(`Index v4    : raw ${formatBytes(indexBuf.length)} | brotli ${formatBytes(indexBr.length)}`);
  console.log(`Total v4    : raw ${formatBytes(combinedRaw)} | brotli ${formatBytes(combinedBr)}`);
  console.log(
    `Savings     : raw -${Math.round((1 - combinedRaw / rawBuf.length) * 100)}% | brotli -${Math.round(
      (1 - combinedBr / origBr.length) * 100
    )}%`
  );
}

main();
