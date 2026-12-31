// Print files: the browser renders the poster and uploads a PNG; the print partner fetches it.
// One interface: in memory now (uploads go to our own route), a Cloud Storage bucket with signed
// URLs before launch (owner's OK to create it).

export interface PrintFileStore {
  /** Keeps a checked file; returns its key. */
  put(orderId: string, bytes: Uint8Array): Promise<string>;
  /** The file, or null (tests and the fake print partner read it). */
  get(key: string): Promise<Uint8Array | null>;
  /** A URL the print partner can fetch the file from. */
  partnerUrl(key: string): string;
  /** True when partnerUrl gives a URL the print partner can reach from the internet. */
  readonly publicUrls: boolean;
}

/** Files in memory, at most `maxFiles` (the oldest go first). For development and tests only. */
export function memoryFileStore(maxFiles = 20): PrintFileStore {
  const files = new Map<string, Uint8Array>();
  return {
    publicUrls: false,
    put(orderId, bytes) {
      const key = `print-files/${orderId}.png`;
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
      return `memory://${key}`;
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
