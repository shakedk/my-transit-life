'use client';
// The top bar's "Order a print" (docs/v2/SHOP.md): shown only when this server has a shop
// (GET /api/shop/products answers). The dialog lets the buyer pick a size, then: the server
// makes the order (bot and license checks), the browser renders the print file with the export
// code (PNG, the product's paper at 300 dpi), uploads it, and goes to the payment page. The
// order page (/order/<id>) takes over from there.

import { useEffect, useId, useRef, useState } from 'react';
import type { Poster } from '@/domain/poster';
import styles from '@/export/ExportDialog.module.css';
import {
  createOrder,
  formatPrice,
  getProducts,
  pngSizeOf,
  ShopError,
  startCheckout,
  uploadPrintFile,
} from '@/shop/client';
import type { Product } from '@/shop/order';
import { useStickerImageState } from '../canvas/useStickerImages';
import { useEditorStore } from '../store';
import { Badge, Button, IconButton, Segmented } from '../ui/controls';
import { screenLanes } from '../ui-store';

interface Shop {
  products: readonly Product[];
  test: boolean;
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

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => controller.current?.abort();
  }, []);

  const close = () => {
    controller.current?.abort();
    onClose();
  };

  const working = (message: string, fraction: number | null = null) =>
    setStep({ kind: 'working', message, fraction });

  async function order(current: Poster, chosen: Product) {
    const abort = new AbortController();
    controller.current = abort;
    try {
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
      working('Opening the payment page…');
      window.location.assign(await startCheckout(created.id));
    } catch (error) {
      if (abort.signal.aborted) return;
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
              <dd>{formatPrice(product.price)}, shipping included</dd>
            </div>
          </dl>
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
          Payment and shipping address on the next page. By ordering you agree to the{' '}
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
            {product ? `Order for ${formatPrice(product.price)}` : 'Order'}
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
