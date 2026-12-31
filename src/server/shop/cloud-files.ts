// Print files in a Cloud Storage bucket (PRINT_FILES_BUCKET; created with the owner's OK, see
// docs/v2/DEPLOY.md "Print files bucket"). The bucket is private. The browser uploads with a
// signed PUT link (30 minutes, PNG only, size capped by the bucket); the print partner downloads
// with a signed GET link (7 days, the most a V4 link allows; Printful copies the file when it
// gets the order). A lifecycle rule on the bucket deletes files after 30 days.
//
// Signing needs the server's service account to sign as itself (Service Account Token Creator on
// itself); on App Hosting the library signs through the IAM API with no key file.

import type { FilePeek, PrintFileStore, UploadTarget } from './files';
import { printFileKey } from './files';

/** How long the browser's upload link works. */
export const UPLOAD_LINK_MS = 30 * 60 * 1000;
/** How long the print partner's download link works (the V4 maximum). */
export const PARTNER_LINK_MS = 7 * 24 * 60 * 60 * 1000;

/** The few bucket operations we use (the library's File, or a fake in tests). */
export interface BucketFile {
  getSignedUrl(config: {
    version: 'v4';
    action: 'write' | 'read';
    expires: number;
    contentType?: string;
    extensionHeaders?: Record<string, string>;
  }): Promise<[string]>;
  save(data: Uint8Array, options: { contentType: string; resumable: false }): Promise<unknown>;
  exists(): Promise<[boolean]>;
  getMetadata(): Promise<[{ size?: string | number | undefined }, ...unknown[]]>;
  download(options?: { start: number; end: number }): Promise<[Uint8Array]>;
}

export interface BucketLike {
  file(name: string): BucketFile;
}

/** Bytes pngSize reads: the signature and the IHDR chunk's start. */
const HEAD_BYTES = 33;

export function cloudFileStore(bucket: BucketLike, now: () => number = Date.now): PrintFileStore {
  return {
    publicUrls: true,
    async uploadTarget(orderId, maxBytes): Promise<UploadTarget> {
      const headers = { 'x-goog-content-length-range': `0,${maxBytes}` };
      const [url] = await bucket.file(printFileKey(orderId)).getSignedUrl({
        version: 'v4',
        action: 'write',
        expires: now() + UPLOAD_LINK_MS,
        contentType: 'image/png',
        extensionHeaders: headers,
      });
      return { url, headers, direct: true };
    },
    async put(orderId, bytes) {
      const key = printFileKey(orderId);
      await bucket.file(key).save(bytes, { contentType: 'image/png', resumable: false });
      return key;
    },
    async peek(orderId): Promise<FilePeek | null> {
      const key = printFileKey(orderId);
      const file = bucket.file(key);
      const [exists] = await file.exists();
      if (!exists) return null;
      const [metadata] = await file.getMetadata();
      const bytes = Number(metadata.size ?? 0);
      const [head] =
        bytes > 0 ? await file.download({ start: 0, end: HEAD_BYTES - 1 }) : [new Uint8Array()];
      return { key, bytes, head };
    },
    async get(key) {
      const file = bucket.file(key);
      const [exists] = await file.exists();
      if (!exists) return null;
      return (await file.download())[0];
    },
    async partnerUrl(key) {
      const [url] = await bucket.file(key).getSignedUrl({
        version: 'v4',
        action: 'read',
        expires: now() + PARTNER_LINK_MS,
      });
      return url;
    },
  };
}
