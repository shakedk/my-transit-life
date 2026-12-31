// The shop's order flow on the server (docs/v2/SHOP.md, "Flow"): create (bot check, license
// check) → print file → checkout → confirm (paid, then sent to the print partner). In the free
// phase an invite code and the buyer's own address take the place of checkout and confirm, and
// the order goes to Printful as a draft for the owner to approve. Every price and status is set
// here. Each step refuses an order in the wrong status, and a repeated step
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
  type RedeemRequest,
  type ShopMode,
  type Upload,
} from '@/shop/order';
import { pngSize, type PrintFileStore } from './files';
import { PRODUCTS, productById } from './products';
import { hashInviteCode, type InviteStore } from './invites';
import type { CheckoutUrls, PaymentProvider, PrintPartner } from './providers';
import { INVITE_PROVIDER, publicOrder, type Order, type OrderStore } from './store';
import type { TurnstileCheck } from './turnstile';
import { followPartner } from './webhook';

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
  /**
   * The free phase: invite codes instead of payments, and the partner that takes the drafts the
   * owner approves (Printful). Unset: the paid shop.
   */
  free?: { invites: InviteStore; print: PrintPartner } | undefined;
  /**
   * The partners whose orders can be read back after a webhook (by name). Unset: `print` and the
   * free phase's partner.
   */
  partners?: readonly PrintPartner[] | undefined;
  /** True while nothing is charged or printed (fake parts). Unset: the payment provider is fake. */
  test?: boolean | undefined;
  now?: () => Date;
  newId?: () => string;
  log?: (message: string) => void;
}

export interface ShopService {
  products(): readonly Product[];
  /** True with fake parts: nothing is charged or printed. */
  isTest(): boolean;
  mode(): ShopMode;
  createOrder(request: CreateOrderRequest): Promise<{ order: PublicOrder; upload: Upload }>;
  attachFile(orderId: string, bytes: Uint8Array): Promise<PublicOrder>;
  /** After a direct upload to storage: checks the stored file like attachFile. */
  finishUpload(orderId: string): Promise<PublicOrder>;
  checkout(orderId: string, urls: CheckoutUrls): Promise<{ redirectUrl: string }>;
  confirm(orderId: string, ref: string): Promise<PublicOrder>;
  /**
   * After a print partner's webhook: reads the order back from its partner and follows it
   * (approved, shipped with tracking, canceled, failed). Null when there is no such order.
   */
  syncPrint(orderId: string): Promise<PublicOrder | null>;
  /** The free phase: the invite code and the address, then a draft at the print partner. */
  redeem(orderId: string, request: RedeemRequest): Promise<PublicOrder>;
  order(orderId: string): Promise<PublicOrder>;
}

const notFound = () => new NetworkError('not-found', 'There is no such order.');
const wrongMode = (mode: ShopMode) =>
  new NetworkError(
    'invalid-input',
    mode === 'free'
      ? 'This shop takes invite codes, not payments.'
      : 'This shop takes payments, not invite codes.',
  );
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

/** The PNG's size when it is exactly the order's print size; else a buyer-facing error. */
function checkedSize(order: Order, bytes: Uint8Array) {
  const size = pngSize(bytes);
  if (!size) throw new NetworkError('invalid-input', 'The print file must be a PNG.');
  const want = printPixels(order);
  if (size.width !== want.width || size.height !== want.height) {
    throw new NetworkError(
      'invalid-input',
      `The print file must be ${want.width} × ${want.height} pixels; this one is ${size.width} × ${size.height}.`,
    );
  }
  return size;
}

export function createShopService(deps: ShopDeps): ShopService {
  const now = deps.now ?? (() => new Date());
  const newId = deps.newId ?? (() => randomBytes(16).toString('base64url'));
  const log = deps.log ?? ((message: string) => console.warn(`[shop] ${message}`));
  const mode: ShopMode = deps.free ? 'free' : 'paid';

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
      // A store may run this again (a Firestore transaction retry): only the last run counts.
      done = null;
      if (current.status !== from) return null;
      done = moved(current, to, patch);
      return done;
    });
    return done;
  }

  async function fileArrived(order: Order, file: NonNullable<Order['file']>): Promise<Order> {
    const next = await move(order.id, 'awaiting_file', 'awaiting_payment', { file });
    if (!next) throw wrongStep((await load(order.id)).status);
    return next;
  }

  async function sendToPrinter(order: Order): Promise<Order> {
    const product = productById(order.productId);
    if (!order.file || !order.buyer) throw new Error('A paid order has no file or buyer');
    try {
      const { ref, partner } = await deps.print.submit(
        order,
        product,
        await deps.files.partnerUrl(order.file.key),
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

  /** The free phase: a draft at the free partner; the order waits for the owner's approval. */
  async function sendDraft(order: Order, partner: PrintPartner): Promise<Order> {
    const product = productById(order.productId);
    if (!order.file || !order.buyer) throw new Error('A free order has no file or buyer');
    try {
      const { ref, partner: taker } = await partner.submit(
        order,
        product,
        await deps.files.partnerUrl(order.file.key),
        order.buyer.address,
        { draft: true },
      );
      const print = { partner: taker ?? partner.name, ref };
      return (
        (await deps.store.update(order.id, (current) =>
          current.status === 'awaiting_approval' && !current.print
            ? { ...current, print, updatedAt: now().toISOString() }
            : null,
        )) ?? (await load(order.id))
      );
    } catch (error) {
      const failure = `print partner (draft): ${error instanceof Error ? error.message : String(error)}`;
      log(`order ${order.id} failed: ${failure}`);
      return (
        (await move(order.id, 'awaiting_approval', 'failed', { failure })) ?? (await load(order.id))
      );
    }
  }

  return {
    products: () => PRODUCTS,
    isTest: () => deps.test ?? deps.payment.name === 'fake',
    mode: () => mode,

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
      const target = await deps.files.uploadTarget(order.id, MAX_PRINT_FILE_BYTES);
      return {
        order: publicOrder(order),
        upload: {
          url: target?.url ?? deps.uploadUrl(order.id),
          method: 'PUT',
          contentType: 'image/png',
          headers: target?.headers ?? {},
          finishUrl: target?.direct ? deps.uploadUrl(order.id) : null,
          width,
          height,
          maxBytes: MAX_PRINT_FILE_BYTES,
        },
      };
    },

    async attachFile(orderId, bytes) {
      const order = await load(orderId);
      if (order.status !== 'awaiting_file') throw wrongStep(order.status);
      const size = checkedSize(order, bytes);
      const key = await deps.files.put(order.id, bytes);
      return publicOrder(await fileArrived(order, { key, bytes: bytes.length, ...size }));
    },

    async finishUpload(orderId) {
      const order = await load(orderId);
      // A repeat after the file was taken.
      if (order.status !== 'awaiting_file' && order.file) return publicOrder(order);
      if (order.status !== 'awaiting_file') throw wrongStep(order.status);
      const stored = await deps.files.peek(order.id);
      if (!stored || stored.bytes === 0) {
        throw new NetworkError('invalid-input', 'The print file did not arrive. Try again.');
      }
      if (stored.bytes > MAX_PRINT_FILE_BYTES) {
        throw new NetworkError('invalid-input', 'The print file is too large.');
      }
      const size = checkedSize(order, stored.head);
      return publicOrder(
        await fileArrived(order, { key: stored.key, bytes: stored.bytes, ...size }),
      );
    },

    async checkout(orderId, urls) {
      if (mode !== 'paid') throw wrongMode(mode);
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

    async redeem(orderId, request) {
      const free = deps.free;
      if (!free) throw wrongMode(mode);
      const order = await load(orderId);
      // Already past this step: a repeat (a double click, a reload).
      if (order.payment?.provider === INVITE_PROVIDER) return publicOrder(order);
      if (order.status !== 'awaiting_payment') throw wrongStep(order.status);
      const hash = hashInviteCode(request.code);
      const result = hash ? await free.invites.redeem(hash, orderId, now()) : 'unknown';
      if (!hash || result === 'unknown') {
        throw new NetworkError(
          'invalid-input',
          'This invite code is not valid. Check it and try again.',
        );
      }
      if (result === 'used') {
        throw new NetworkError('invalid-input', 'This invite code was already used.');
      }
      const buyer = { email: request.email, address: request.address };
      // Only the request that moves the order sends the draft.
      const waiting = await move(orderId, 'awaiting_payment', 'awaiting_approval', {
        buyer,
        payment: { provider: INVITE_PROVIDER, ref: hash },
      });
      if (!waiting) return publicOrder(await load(orderId));
      return publicOrder(await sendDraft(waiting, free.print));
    },

    async syncPrint(orderId) {
      const order = await deps.store.get(orderId);
      if (!order) return null;
      const partners = deps.partners ?? [deps.print, ...(deps.free ? [deps.free.print] : [])];
      const partner = order.print && partners.find((p) => p.name === order.print?.partner);
      if (!partner?.lookup) return publicOrder(order);
      const state = await partner.lookup(order.id);
      if (!state) return publicOrder(order);
      const at = now();
      const next = await deps.store.update(orderId, (current) => followPartner(current, state, at));
      if (next && next.status !== order.status)
        log(`order ${orderId}: ${order.status} → ${next.status}`);
      return publicOrder(next ?? order);
    },

    async order(orderId) {
      return publicOrder(await load(orderId));
    },
  };
}
