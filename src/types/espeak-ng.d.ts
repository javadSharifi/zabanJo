declare module 'espeak-ng' {
  interface ESpeakNgModule {
    FS: {
      writeFile: (path: string, data: string | Uint8Array) => void;
      readFile: (path: string, opts: { encoding: 'utf8' }) => string;
    };
  }
  interface ESpeakNgOptions {
    wasmBinary?: ArrayBuffer | Uint8Array;
    arguments?: string[];
    noInitialRun?: boolean;
    locateFile?: (path: string, prefix: string) => string;
    preRun?: Array<(mod: ESpeakNgModule) => void>;
    print?: (text: string) => void;
    printErr?: (text: string) => void;
  }
  export default function ESpeakNG(options?: ESpeakNgOptions): Promise<ESpeakNgModule>;
}
