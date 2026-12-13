/** The part of `tesseract-wasm` used here: its `exports` hide its own types. */
declare module 'tesseract-wasm' {
  export interface OCREngine {
    setVariable(name: string, value: string): void;
    loadModel(model: Uint8Array): void;
    loadImage(image: {
      readonly data: Uint8ClampedArray;
      readonly width: number;
      readonly height: number;
    }): void;
    clearImage(): void;
    /** Reads the picture, when it is not done yet. */
    getHOCR(): string;
    destroy(): void;
  }
  /** Whether the runtime has the WebAssembly features of the fast build (SIMD). */
  export function supportsFastBuild(): boolean;
  export function createOCREngine(options: {
    readonly wasmBinary?: Uint8Array;
  }): Promise<OCREngine>;
}
