// The shop's order flow on the server (docs/v2/SHOP.md, "Flow"): create (bot check, license
// check) → print file → checkout → confirm (paid, then sent to the print partner). Every price
// and status is set here. Each step refuses an order in the wrong status, and a repeated step
// (a double click, a second webhook) changes nothing.

import { randomBytes } from 'node:crypto';
import { NetworkError, type SaleUse } from '@/domain/network';
import { paperPixels } from '@/domain/paper';
import { saleProblem } from '@/shop/license';
import {
  canMove,
  type CreateOrderRequest,
  type OrderStatus,
  type Product,
  type PublicOrder,
  type Upload,
} from '@/shop/order';
import { pngSize, type PrintFileStore } from './files';
import { PRODUCTS, productById } from './products';
import type { CheckoutUrls, PaymentProvider, PrintPartner } from './providers';
import { publicOrder, type Order, type OrderStore } from './store';
import type { TurnstileCheck } from './turnstile';

/** Most bytes of one print file (the print partners take up to 100–200 MB). */
export const MAX_PRINT_FILE_BYTES = 150 * 1024 * 1024;

/** A system's name and license answer, looked up fresh on the server. */
export type SystemLookup = (
  networkId: string,
) => Promise<{ name: string; saleUse?: SaleUse | undefined }>;

export interface ShopDeps {
  store: OrderStore;
  files: PrintFileStore;
  payment: PaymentProvider;
  print: PrintPartner;
  turnstile: TurnstileCheck;
  systems: SystemLookup;
  /** The upload URL for an order (our own route, or a signed bucket URL). */
  uploadUrl: (orderId: string) => string;
  now?: () => Date;
  newId?: () => string;
  log?: (message: string) => void;
}

export interface ShopService {
  products(): readonly Product[];
  /** True with the fake payment provider: nothing is charged. */
  isTest(): boolean;
  createOrder(request: CreateOrderRequest): Promise<{ order: PublicOrder; upload: Upload }>;
  attachFile(orderId: string, bytes: Uint8Array): Promise<PublicOrder>;
  checkout(orderId: string, urls: CheckoutUrls): Promise<{ redirectUrl: string }>;
  confirm(orderId: string, ref: string): Promise<PublicOrder>;
  order(orderId: string): Promise<PublicOrder>;
}

const notFound = () => new NetworkError('not-found', 'There is no such order.');
const wrongStep = (status: OrderStatus) =>
  new NetworkError(
    'invalid-input',
    `This order cannot do that now (it is ${status.replace('_', ' ')}).`,
  );

/** The print file's pixel size for an order. */
export function printPixels(order: Pick<Order, 'productId' | 'orientation'>) {
  const product = productById(order.productId);
  return paperPixels(product.paper, order.orientation, product.dpi);
}

export function createShopService(deps: ShopDeps): ShopService {
  const now = deps.now ?? (() => new Date());
  const newId = deps.newId ?? (() => randomBytes(16).toString('base64url'));
  const log = deps.log ?? ((message: string) => console.warn(`[shop] ${message}`));

  async function load(orderId: string): Promise<Order> {
    const order = await deps.store.get(orderId);
    if (!order) throw notFound();
    return order;
  }

  /** The order moved on to `to` (ORDER_MOVES must allow it). */
  function moved(order: Order, to: OrderStatus, patch: Partial<Order> = {}): Order {
    if (!canMove(order.status, to))
      throw new Error(`An order cannot go from ${order.status} to ${to}`);
    return { ...order, ...patch, status: to, updatedAt: now().toISOString() };
  }

  /**
   * Moves the order from `from` to `to` if it is still in `from`. Returns the moved order, or
   * null when another request moved it first (so only one request does the next step).
   */
  async function move(
    orderId: string,
    from: OrderStatus,
    to: OrderStatus,
    patch: Partial<Order> = {},
  ): Promise<Order | null> {
    let done: Order | null = null;
    await deps.store.update(orderId, (current) => {
      if (current.status !== from) return null;
      done = moved(current, to, patch);
      return done;
    });
    return done;
  }

  async function sendToPrinter(order: Order): Promise<Order> {
    const product = productById(order.productId);
    if (!order.file || !order.buyer) throw new Error('A paid order has no file or buyer');
    try {
      const { ref, partner } = await deps.print.submit(
        order,
        product,
        deps.files.partnerUrl(order.file.key),
        order.buyer.address,
      );
      const print = { partner: partner ?? deps.print.name, ref };
      return (await move(order.id, 'paid', 'submitted', { print })) ?? (await load(order.id));
    } catch (error) {
      const failure = `print partner: ${error instanceof Error ? error.message : String(error)}`;
      log(`order ${order.id} failed: ${failure}`);
      return (await move(order.id, 'paid', 'failed', { failure })) ?? (await load(order.id));
    }
  }

  return {
    products: () => PRODUCTS,
    isTest: () => deps.payment.name === 'fake',

    async createOrder(request) {
      if (!(await deps.turnstile.verify(request.turnstileToken))) {
        throw new NetworkError(
          'invalid-input',
          'The bot check failed. Reload the page and try again.',
        );
      }
      const ids = [...new Set(request.networkIds)];
      const systems = await Promise.all(
        ids.map((id) => deps.systems(id).catch(() => ({ name: id }))),
      );
      const problem = saleProblem(systems);
      if (problem) throw new NetworkError('invalid-input', problem);
      const created = now().toISOString();
      const order: Order = {
        id: newId(),
        status: 'awaiting_file',
        productId: request.productId,
        orientation: request.orientation,
        networkIds: ids,
        createdAt: created,
        updatedAt: created,
        file: null,
        payment: null,
        buyer: null,
        print: null,
        tracking: null,
        failure: null,
      };
      await deps.store.create(order);
      const { width, height } = printPixels(order);
      return {
        order: publicOrder(order),
        upload: {
          url: deps.uploadUrl(order.id),
          method: 'PUT',
          contentType: 'image/png',
          width,
          height,
          maxBytes: MAX_PRINT_FILE_BYTES,
        },
      };
    },

    async attachFile(orderId, bytes) {
      const order = await load(orderId);
      if (order.status !== 'awaiting_file') throw wrongStep(order.status);
      const size = pngSize(bytes);
      if (!size) throw new NetworkError('invalid-input', 'The print file must be a PNG.');
      const want = printPixels(order);
      if (size.width !== want.width || size.height !== want.height) {
        throw new NetworkError(
          'invalid-input',
          `The print file must be ${want.width} × ${want.height} pixels; this one is ${size.width} × ${size.height}.`,
        );
      }
      const key = await deps.files.put(order.id, bytes);
      const file = { key, bytes: bytes.length, ...size };
      const next = await move(orderId, 'awaiting_file', 'awaiting_payment', { file });
      if (!next) throw wrongStep((await load(orderId)).status);
      return publicOrder(next);
    },

    async checkout(orderId, urls) {
      const order = await load(orderId);
      if (order.status !== 'awaiting_payment') throw wrongStep(order.status);
      const product = productById(order.productId);
      const { ref, redirectUrl } = await deps.payment.createCheckout(order, product, urls);
      await deps.store.update(orderId, (current) =>
        current.status === 'awaiting_payment'
          ? {
              ...current,
              payment: { provider: deps.payment.name, ref },
              updatedAt: now().toISOString(),
            }
          : null,
      );
      return { redirectUrl };
    },

    async confirm(orderId, ref) {
      const order = await load(orderId);
      // Already past payment: a repeat (a reload of the order page, a second webhook).
      if (order.status !== 'awaiting_payment') return publicOrder(order);
      if (!order.payment || order.payment.ref !== ref) {
        throw new NetworkError('invalid-input', 'This payment is not for this order.');
      }
      const result = await deps.payment.confirm(ref);
      if (!result.paid) return publicOrder(order);
      const buyer = { email: result.email, address: result.address };
      // Only the request that moves the order to paid sends it to the print partner.
      const paid = await move(orderId, 'awaiting_payment', 'paid', { buyer });
      if (!paid) return publicOrder(await load(orderId));
      return publicOrder(await sendToPrinter(paid));
    },

    async order(orderId) {
      return publicOrder(await load(orderId));
    },
  };
}
