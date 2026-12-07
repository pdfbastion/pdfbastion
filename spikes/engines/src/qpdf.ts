/**
 * qpdf WASM wrapper: the package exposes the qpdf CLI (`callMain`) over an in-memory FS.
 */
import createModule from '@neslinesli93/qpdf-wasm';

interface QpdfModule {
  callMain(args: string[]): number;
  FS: {
    init(
      input: null,
      output: (byte: number | null) => void,
      error: (byte: number | null) => void,
    ): void;
    writeFile(path: string, data: Uint8Array): void;
    readFile(path: string): Uint8Array;
    unlink(path: string): void;
  };
}

export interface QpdfRun {
  code: number;
  stdout: string;
  stderr: string;
}

export interface Qpdf {
  run(
    args: string[],
    files?: Record<string, Uint8Array>,
  ): QpdfRun & { read(path: string): Uint8Array };
}

/**
 * `locateFile` returns the WASM location: a file path in Node, a URL in browsers.
 * One module serves many `callMain` calls (verified in the spikes).
 */
export async function loadQpdf(locateFile: () => string): Promise<Qpdf> {
  let stdout: number[] = [];
  let stderr: number[] = [];
  const decoder = new TextDecoder();
  const factory = createModule as unknown as (
    options: Record<string, unknown>,
  ) => Promise<QpdfModule>;
  const m = await factory({
    locateFile,
    noInitialRun: true,
    thisProgram: 'qpdf',
    // `print`/`printErr` are ignored by this build (Node writes straight to fd 1/2), so the
    // standard streams are replaced byte by byte before the runtime starts.
    preRun: [
      (mod: QpdfModule) =>
        mod.FS.init(
          null,
          (byte) => {
            if (byte !== null) stdout.push(byte);
          },
          (byte) => {
            if (byte !== null) stderr.push(byte);
          },
        ),
    ],
  });
  return {
    run(args, files = {}) {
      stdout = [];
      stderr = [];
      for (const [path, data] of Object.entries(files)) m.FS.writeFile(path, data);
      let code: number;
      try {
        code = m.callMain(args);
      } catch (error) {
        // Emscripten throws ExitStatus when main calls exit() with noExitRuntime.
        const status = (error as { status?: unknown }).status;
        if (typeof status !== 'number') throw error;
        code = status;
      }
      return {
        code,
        stdout: decoder.decode(Uint8Array.from(stdout)),
        stderr: decoder.decode(Uint8Array.from(stderr)),
        read: (path: string) => m.FS.readFile(path),
      };
    },
  };
}
