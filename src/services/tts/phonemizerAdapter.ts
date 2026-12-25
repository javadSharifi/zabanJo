/**
 * Swappable phonemizer adapter isolating `espeak-ng` WASM.
 *
 * LICENSE NOTICE:
 * The default adapter wraps `espeak-ng@1.0.2`, which is licensed under **GPL-3.0-or-later**.
 * If this app is ever distributed publicly as a proprietary/closed-source build,
 * review GPL compliance or replace this single module with an Apache-2.0 / MIT phonemizer
 * implementing `PhonemizerAdapter` without touching the TTS engine or UI.
 */

export interface PhonemizerAdapter {
  readonly id: string;
  readonly license: string;
  readonly wasmSizeBytes: number;
  prepare(loadWasm: () => Promise<ArrayBuffer>): Promise<void>;
  textToIpa(text: string, lang: string): Promise<string>;
}

const PUNCTUATION_SPLIT_RE = /([.,!?;:…—()"]+)/;

function normalizeEspeakIpa(raw: string): string {
  return (
    raw
      // Remove zero-width joiners/non-joiners emitted by espeak-ng
      .replace(/[\u200d\u200c]/g, '')
      // Align common affricates to single-character symbols present in Kitten TTS 2 Nano vocab.json
      .replace(/tʃ/g, 'ʧ')
      .replace(/dʒ/g, 'ʤ')
      .replace(/tɕ/g, 'ʨ')
      .replace(/dʑ/g, 'ʥ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

class EspeakNgWasmAdapter implements PhonemizerAdapter {
  readonly id = 'espeak-ng-wasm';
  readonly license = 'GPL-3.0-or-later';
  private wasmBinary: ArrayBuffer | null = null;
  private factory:
    | ((opts: {
        wasmBinary?: ArrayBuffer;
        arguments?: string[];
        locateFile?: (path: string) => string;
        preRun?: Array<(mod: {
          FS: {
            writeFile: (p: string, d: string | Uint8Array) => void;
            readFile: (p: string, o: { encoding: 'utf8' }) => string;
          };
        }) => void>;
        print?: (t: string) => void;
        printErr?: (t: string) => void;
      }) => Promise<{
        FS: {
          writeFile: (p: string, d: string | Uint8Array) => void;
          readFile: (p: string, o: { encoding: 'utf8' }) => string;
        };
      }>)
    | null = null;

  get wasmSizeBytes(): number {
    return this.wasmBinary ? this.wasmBinary.byteLength : 0;
  }

  async prepare(loadWasm: () => Promise<ArrayBuffer>): Promise<void> {
    if (this.wasmBinary && this.factory) return;
    // Dynamic import keeps espeak-ng JS out of the initial app bundle
    const [mod, wasm] = await Promise.all([
      import('espeak-ng'),
      this.wasmBinary ? Promise.resolve(this.wasmBinary) : loadWasm(),
    ]);
    this.wasmBinary = wasm;
    this.factory = mod.default;
  }

  async textToIpa(text: string, lang: string): Promise<string> {
    if (!this.factory || !this.wasmBinary) {
      throw new Error('Phonemizer adapter not initialized');
    }

    const parts = text.split(PUNCTUATION_SPLIT_RE);
    const out: string[] = [];
    const espeakLang = lang.toLowerCase().split('-')[0] || 'it';

    for (const part of parts) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      if (PUNCTUATION_SPLIT_RE.test(part)) {
        out.push(trimmed);
        continue;
      }

      // Pass UTF-8 text via virtual FS file (`-f in.txt`) without `-b=1` so accented
      // Italian characters like `è` and `àncora` are phonemized accurately.
      const instance = await this.factory({
        wasmBinary: this.wasmBinary.slice(0),
        locateFile: (p: string) => `/vendor/kitten-tts/${p}`,
        arguments: ['--phonout', 'out.ipa', '-q', '--ipa', '-v', espeakLang, '-f', 'in.txt'],
        preRun: [
          (m) => {
            m.FS.writeFile('in.txt', trimmed);
          },
        ],
        print: () => {},
        printErr: () => {},
      });
      const rawIpa = instance.FS.readFile('out.ipa', { encoding: 'utf8' });
      const cleaned = normalizeEspeakIpa(rawIpa);
      if (cleaned) {
        if (out.length > 0) out.push(' ');
        out.push(cleaned);
      }
    }

    return out
      .join('')
      .replace(/\s+([.,!?;:])/g, '$1')
      .replace(/([.,!?;:])([^\s])/g, '$1 $2')
      .replace(/\s+/g, ' ')
      .trim();
  }
}

let activeAdapter: PhonemizerAdapter = new EspeakNgWasmAdapter();

export function getPhonemizerAdapter(): PhonemizerAdapter {
  return activeAdapter;
}

/** Allows swapping out espeak-ng later without changing Kitten TTS inference code. */
export function setPhonemizerAdapter(adapter: PhonemizerAdapter): void {
  activeAdapter = adapter;
}
