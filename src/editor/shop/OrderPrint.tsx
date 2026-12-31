'use client';
// The top bar's "Order a print" (docs/v2/SHOP.md): shown only when this server has a shop
// (GET /api/shop/products answers). The dialog lets the buyer pick a size, then: the server
// makes the order (bot and license checks), the browser renders the print file with the export
// code (PNG, the product's paper at 300 dpi), uploads it, and goes to the payment page. In the
// free phase the buyer types an invite code and an address instead, and the dialog sends them
// after the upload; a wrong code can be fixed and sent again with no new print file, also
// after a page refresh (pending-order.ts keeps the uploaded order 24 hours). The order
// page (/order/<id>) takes over from there.

import { track } from '@/analytics/track';
import { useEffect, useId, useRef, useState } from 'react';
import type { Poster } from '@/domain/poster';
import styles from '@/export/ExportDialog.module.css';
import {
  createOrder,
  formatPrice,
  getProducts,
  pngSizeOf,
  redeemInvite,
  ShopError,
  startCheckout,
  uploadPrintFile,
} from '@/shop/client';
import {
  EMPTY_FREE_FORM,
  freeFormProblem,
  guessCountry,
  redeemInput,
  type FreeForm,
} from '@/shop/free-order';
import type { Product, ShopMode } from '@/shop/order';
import {
  clearPendingOrder,
  loadPendingOrder,
  posterFingerprint,
  savePendingOrder,
} from '@/shop/pending-order';
import { useStickerImageState } from '../canvas/useStickerImages';
import { useEditorStore } from '../store';
import { Badge, Button, IconButton, Segmented } from '../ui/controls';
import { screenLanes } from '../ui-store';
import { FreeOrderForm } from './FreeOrderForm';

interface Shop {
  products: readonly Product[];
  test: boolean;
  mode: ShopMode;
}

type Step =
  | { kind: 'choose' }
  | { kind: 'working'; message: string; fraction: number | null }
  | { kind: 'error'; message: string };

/** The shop's products, or null while loading and when the server has no shop. */
function useShop(): Shop | null {
  const [shop, setShop] = useState<Shop | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    getProducts(controller.signal)
      .then((answer) => {
        if (answer && answer.products.length > 0) setShop(answer);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  return shop;
}

function OrderDialog({ shop, onClose }: { shop: Shop; onClose: () => void }) {
  const poster = useEditorStore((s) => s.poster);
  const { images, ready } = useStickerImageState(poster);
  const dialog = useRef<HTMLDialogElement>(null);
  const descriptionId = useId();
  const [productId, setProductId] = useState(shop.products[0]?.id ?? 'print-a4-matte');
  const [step, setStep] = useState<Step>({ kind: 'choose' });
  const controller = useRef<AbortController | null>(null);
  const product = shop.products.find((p) => p.id === productId) ?? shop.products[0];
  const free = shop.mode === 'free';
  const [form, setForm] = useState<FreeForm>(() => ({
    ...EMPTY_FREE_FORM,
    country: guessCountry(navigator.language),
  }));

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => controller.current?.abort();
  }, []);

  useEffect(() => {
    track({ name: 'order_step', props: { step: 'opened', mode: shop.mode, paper: null } });
  }, [shop.mode]);

  const close = () => {
    controller.current?.abort();
    onClose();
  };

  const working = (message: string, fraction: number | null = null) =>
    setStep({ kind: 'working', message, fraction });

  /** Makes the order and uploads its print file; returns the order's id. */
  async function makeOrder(current: Poster, chosen: Product, abort: AbortController) {
    working('Checking the order…');
    const { order: created, upload } = await createOrder({
      productId: chosen.id,
      orientation: current.layout.orientation,
      networkIds: [...new Set(current.routes.map((r) => r.networkId))],
      // The Turnstile widget comes with its keys (docs/v2/SHOP.md, "Before launch").
      turnstileToken: 'none',
    });
    working('Making the print file…', 0);
    const { exportPoster } = await import('@/export/export-poster');
    const file = await exportPoster(current, {
      format: 'png',
      paper: chosen.paper,
      dpi: chosen.dpi,
      signal: abort.signal,
      stickerImages: images,
      lanes: screenLanes.current,
      onProgress: (p) => working(p.message, p.fraction),
    });
    const size = await pngSizeOf(file);
    if (size?.width !== upload.width || size.height !== upload.height) {
      throw new ShopError(
        `This browser cannot make a ${chosen.paper} print file at ${chosen.dpi} dpi. Try a smaller size, or another computer.`,
      );
    }
    working('Uploading the print file…');
    await uploadPrintFile(upload, file);
    track({
      name: 'order_step',
      props: { step: 'uploaded', mode: shop.mode, paper: chosen.paper },
    });
    return created.id;
  }

  async function order(current: Poster, chosen: Product) {
    const abort = new AbortController();
    controller.current = abort;
    const note = (name: 'started' | 'uploaded' | 'redeemed' | 'checkout' | 'failed') =>
      track({ name: 'order_step', props: { step: name, mode: shop.mode, paper: chosen.paper } });
    note('started');
    try {
      if (!free) {
        const id = await makeOrder(current, chosen, abort);
        working('Opening the payment page…');
        note('checkout');
        window.location.assign(await startCheckout(id));
        return;
      }
      const problem = freeFormProblem(form);
      if (problem) {
        setStep({ kind: 'error', message: problem });
        return;
      }
      // A free order of this poster and size whose file is already uploaded (kept 24 h in the
      // browser, so a refresh keeps it too): only the code is sent again.
      const fingerprint = posterFingerprint(current);
      const stored = loadPendingOrder({ productId: chosen.id, poster: fingerprint });
      const upload = async () => {
        const id = await makeOrder(current, chosen, abort);
        savePendingOrder({ orderId: id, productId: chosen.id, poster: fingerprint });
        return id;
      };
      let id = stored?.orderId ?? (await upload());
      working('Checking your invite code…');
      try {
        await redeemInvite(id, redeemInput(form));
      } catch (error) {
        // The server lost the stored order (a restart): make it again, once.
        if (!stored || !(error instanceof ShopError) || error.code !== 'not-found') throw error;
        clearPendingOrder();
        id = await upload();
        working('Checking your invite code…');
        await redeemInvite(id, redeemInput(form));
      }
      clearPendingOrder();
      note('redeemed');
      window.location.assign(`/order/${encodeURIComponent(id)}`);
    } catch (error) {
      if (abort.signal.aborted) return;
      note('failed');
      setStep({
        kind: 'error',
        message:
          error instanceof ShopError ? error.message : 'Something went wrong. Try again later.',
      });
    }
  }

  const running = step.kind === 'working';
  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby="order-print-title"
      aria-describedby={descriptionId}
      onClose={close}
      data-testid="order-dialog"
    >
      <div className={styles.body}>
        <div className={styles.head}>
          <h2 id="order-print-title" className={styles.title}>
            Order a print
          </h2>
          <IconButton icon="close" label="Close" onClick={close} />
        </div>
        <p id={descriptionId} className={styles.lead}>
          {poster.text.title.trim() || poster.name} · {poster.layout.orientation}
        </p>
        {shop.test ? (
          <p className={styles.note}>
            <Badge tone="sample">Test shop</Badge> Nothing is charged and nothing is printed.
          </p>
        ) : null}
        <fieldset className={styles.fieldset} disabled={running}>
          <legend className={styles.visuallyHidden}>Print</legend>
          <Segmented
            label="Size"
            value={productId}
            options={shop.products.map((p) => ({ value: p.id, label: p.paper }))}
            onChange={(id) => {
              setProductId(id);
              setStep({ kind: 'choose' });
            }}
          />
        </fieldset>
        {product ? (
          <dl className={styles.readout} data-testid="order-product">
            <div>
              <dt>Print</dt>
              <dd>{product.label}</dd>
            </div>
            <div>
              <dt>Price</dt>
              <dd>
                {free
                  ? 'Free, with your invite code'
                  : `${formatPrice(product.price)}, shipping included`}
              </dd>
            </div>
          </dl>
        ) : null}
        {free ? (
          <fieldset className={styles.fieldset} disabled={running}>
            <legend className={styles.visuallyHidden}>Invite and shipping address</legend>
            <FreeOrderForm form={form} onChange={setForm} />
          </fieldset>
        ) : null}
        {step.kind === 'working' ? (
          <div className={styles.progress}>
            {step.fraction === null ? null : (
              <progress
                className={styles.bar}
                max={1}
                value={step.fraction}
                aria-label="Print file progress"
              />
            )}
            <p className={styles.status} aria-live="polite">
              {step.message}
            </p>
          </div>
        ) : null}
        {step.kind === 'error' ? (
          <p className={styles.error} role="alert">
            {step.message}
          </p>
        ) : null}
        <p className={styles.note}>
          {free
            ? 'We check each free order by hand before it goes to print. '
            : 'Payment and shipping address on the next page. '}
          By ordering you agree to the{' '}
          <a href="/terms" target="_blank" rel="noopener">
            Terms of Use
          </a>
          .
        </p>
        <div className={styles.actions}>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button
            variant="primary"
            busy={running}
            disabled={!product || !ready || running || poster.routes.length === 0}
            onClick={() => {
              if (product) void order(useEditorStore.getState().poster, product);
            }}
          >
            {free
              ? 'Order for free'
              : product
                ? `Order for ${formatPrice(product.price)}`
                : 'Order'}
          </Button>
        </div>
      </div>
    </dialog>
  );
}

/** The button and its dialog; nothing when the server has no shop. */
export function OrderPrint({
  className,
  labelClassName,
}: {
  className?: string | undefined;
  /** The label's class (the top bar hides it on narrow screens). */
  labelClassName?: string | undefined;
}) {
  const shop = useShop();
  const [open, setOpen] = useState(false);
  if (!shop) return null;
  return (
    <>
      <Button
        variant="ghost"
        icon="image"
        aria-haspopup="dialog"
        className={className}
        onClick={() => setOpen(true)}
        title="Order a printed poster"
      >
        <span className={labelClassName}>Order a print</span>
      </Button>
      {open ? <OrderDialog shop={shop} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
