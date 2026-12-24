/** The part of `libheif-js` (1.23) used here: its own types leave these functions as `any`. */
declare module 'libheif-js/libheif-wasm/libheif-bundle.mjs' {
  interface Status {
    readonly code: unknown;
    readonly message?: string;
  }
  type Handle = object;
  interface Channel {
    readonly id: unknown;
    readonly width: number;
    readonly height: number;
    readonly stride: number;
    /** In the memory of the engine: gone once the image is released. */
    readonly data: Uint8Array;
  }
  interface Decoded {
    readonly image: object;
    readonly channels: readonly Channel[];
  }
  export interface LibHeif {
    readonly heif_error_code: { readonly heif_error_Ok: unknown };
    readonly heif_colorspace: { readonly heif_colorspace_RGB: unknown };
    readonly heif_chroma: { readonly heif_chroma_interleaved_RGBA: unknown };
    heif_context_alloc(): object;
    heif_context_free(context: object): void;
    heif_context_read_from_memory(context: object, bytes: Uint8Array): Status;
    heif_js_context_get_primary_image_handle(context: object): Handle | Status | null;
    heif_image_handle_get_width(handle: Handle): number;
    heif_image_handle_get_height(handle: Handle): number;
    heif_image_handle_release(handle: Handle): void;
    heif_js_decode_image2(
      handle: Handle,
      colorspace: unknown,
      chroma: unknown,
    ): Decoded | Status | null | Promise<Decoded | Status | null>;
    heif_image_release(image: object): void;
  }
  export default function load(): Promise<LibHeif> | LibHeif;
}
