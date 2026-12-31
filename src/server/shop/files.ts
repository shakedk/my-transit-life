// Print files: the browser renders the poster and uploads a PNG; the print partner fetches it.
// Two stores: in memory (development and tests; uploads go to our own route) and a Cloud Storage
// bucket (cloud-files.ts): the browser uploads straight to the bucket with a signed link (Cloud
// Run takes at most 32 MB per request; an A1 file can be larger), and the print partner downloads
// it with another signed link.

/** Where the browser sends the print file. */
export interface UploadTarget {
  /** A signed bucket URL for a PUT. */
  url: string;
  /** Headers the upload must send as they are (they are part of the signature). */
  headers: Readonly<Record<string, string>>;
  /** True: after the upload, the browser tells our server (POST /api/shop/orders/<id>/file). */
  direct: boolean;
}

/** A stored file's size and first bytes (enough for pngSize). */
export interface FilePeek {
  key: string;
  bytes: number;
  head: Uint8Array;
}

export interface PrintFileStore {
  /** True when partnerUrl gives a URL the print partner can reach from the internet. */
  readonly publicUrls: boolean;
  /**
   * Where the browser uploads this order's file, or null: to our own route, which calls put.
   * `maxBytes` is enforced by the bucket for direct uploads.
   */
  uploadTarget(orderId: string, maxBytes: number): Promise<UploadTarget | null>;
  /** Keeps a checked file; returns its key. */
  put(orderId: string, bytes: Uint8Array): Promise<string>;
  /** After a direct upload: the stored file's size and first bytes, or null when there is none. */
  peek(orderId: string): Promise<FilePeek | null>;
  /** The file, or null (tests and the fake print partner read it). */
  get(key: string): Promise<Uint8Array | null>;
  /** A URL the print partner can fetch the file from. */
  partnerUrl(key: string): Promise<string>;
}

/** The key of an order's print file. */
export const printFileKey = (orderId: string) => `print-files/${orderId}.png`;

/** Files in memory, at most `maxFiles` (the oldest go first). For development and tests only. */
export function memoryFileStore(maxFiles = 20): PrintFileStore {
  const files = new Map<string, Uint8Array>();
  return {
    publicUrls: false,
    uploadTarget: () => Promise.resolve(null),
    peek: () => Promise.resolve(null),
    put(orderId, bytes) {
      const key = printFileKey(orderId);
      files.delete(key);
      files.set(key, bytes);
      while (files.size > maxFiles) {
        const oldest = files.keys().next().value;
        if (oldest === undefined) break;
        files.delete(oldest);
      }
      return Promise.resolve(key);
    },
    get(key) {
      return Promise.resolve(files.get(key) ?? null);
    },
    partnerUrl(key) {
      return Promise.resolve(`memory://${key}`);
    },
  };
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** A PNG's pixel size from its header, or null when the bytes are not a PNG. */
export function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24) return null;
  if (!PNG_SIGNATURE.every((b, i) => bytes[i] === b)) return null;
  // The first chunk must be IHDR: length (4), "IHDR" (4), width (4), height (4).
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const type = String.fromCharCode(...bytes.subarray(12, 16));
  if (type !== 'IHDR') return null;
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  return width > 0 && height > 0 ? { width, height } : null;
}
