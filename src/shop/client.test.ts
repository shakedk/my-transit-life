import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatPrice,
  getOrder,
  getProducts,
  pngSizeOf,
  ShopError,
  uploadPrintFile,
} from './client';

afterEach(() => vi.unstubAllGlobals());

const answer = (body: unknown, status = 200) =>
  vi.fn<typeof fetch>(() => Promise.resolve(Response.json(body, { status })));

describe('the shop client', () => {
  it('says there is no shop when the products route is missing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(() => Promise.resolve(new Response('', { status: 404 }))),
    );
    expect(await getProducts()).toBeNull();
  });

  it("turns an error body into a ShopError with the server's message", async () => {
    vi.stubGlobal(
      'fetch',
      answer({ error: { code: 'not-found', message: 'There is no such order.' } }, 404),
    );
    await expect(getOrder('x')).rejects.toThrow(
      new ShopError('There is no such order.', 'not-found'),
    );
  });

  it('refuses an answer that breaks the contract', async () => {
    vi.stubGlobal('fetch', answer({ products: 'many' }));
    await expect(getProducts()).rejects.toThrow(/could not read/);
  });

  it('does not upload a file over the limit', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const upload = {
      url: '/u',
      method: 'PUT',
      contentType: 'image/png',
      headers: {},
      finishUrl: null,
      width: 1,
      height: 1,
      maxBytes: 3,
    } as const;
    await expect(uploadPrintFile(upload, new Blob(['12345']))).rejects.toThrow(/too large/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uploads straight to storage with the signed headers, then asks our server', async () => {
    const order = {
      id: 'order00000000000000001',
      status: 'awaiting_payment',
      product: {
        id: 'print-a4-matte',
        label: 'A4',
        paper: 'A4',
        dpi: 300,
        price: { amount: 2900, currency: 'USD' },
      },
      createdAt: '2026-12-31T12:00:00.000Z',
      free: false,
      tracking: null,
    };
    const fetchMock = vi.fn<typeof fetch>((url) =>
      Promise.resolve(
        typeof url === 'string' && url.startsWith('https://storage')
          ? new Response('')
          : Response.json({ order }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const upload = {
      url: 'https://storage.googleapis.com/bucket/print-files/x.png?X-Goog-Signature=1',
      method: 'PUT',
      contentType: 'image/png',
      headers: { 'x-goog-content-length-range': '0,100' },
      finishUrl: '/api/shop/orders/x/file',
      width: 1,
      height: 1,
      maxBytes: 100,
    } as const;
    expect((await uploadPrintFile(upload, new Blob(['png']))).status).toBe('awaiting_payment');
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toEqual({
      'x-goog-content-length-range': '0,100',
      'content-type': 'image/png',
    });
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/shop/orders/x/file');
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe('POST');

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(() => Promise.resolve(new Response('', { status: 403 }))),
    );
    await expect(uploadPrintFile(upload, new Blob(['png']))).rejects.toThrow(/upload stopped/);
  });

  it('reads a PNG size and formats prices', async () => {
    const head = new Uint8Array(24);
    head.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
    new DataView(head.buffer).setUint32(16, 2480);
    new DataView(head.buffer).setUint32(20, 3508);
    expect(await pngSizeOf(new Blob([head]))).toEqual({ width: 2480, height: 3508 });
    expect(await pngSizeOf(new Blob(['not a png at all, no....']))).toBeNull();
    expect(formatPrice({ amount: 2900, currency: 'USD' })).toBe('$29.00');
  });
});
