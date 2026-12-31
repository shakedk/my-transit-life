'use client';
// The order page's body (/order/<id>): the buyer's receipt and status. Back from the payment
// page with `?ref=`, it confirms the payment once; then it shows the status, and checks again
// every few seconds while the order is on its way to the print partner.

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { confirmOrder, formatPrice, getOrder, ShopError } from './client';
import type { OrderStatus as Status, PublicOrder } from './order';
import styles from './OrderStatus.module.css';

const STATUS_TEXT: Readonly<Record<Status, { title: string; body: string }>> = {
  awaiting_file: {
    title: 'Not finished',
    body: 'This order has no print file yet. Go back to the editor and order again.',
  },
  awaiting_payment: {
    title: 'Waiting for payment',
    body: 'We have not had the payment yet. If you paid, this page updates in a moment.',
  },
  awaiting_approval: {
    title: 'Waiting for approval',
    body: 'Thank you! We check each free order by hand, then send it to the printer. You get an email when it ships.',
  },
  paid: { title: 'Paid', body: 'Thank you! We are sending your poster to the printer.' },
  submitted: {
    title: 'At the printer',
    body: 'Thank you! Your poster is being printed. You get an email when it ships.',
  },
  shipped: { title: 'On its way', body: 'Your poster has shipped.' },
  failed: {
    title: 'Something went wrong',
    body: 'We could not send your order to the printer. We will contact you, and refund you if we cannot print it.',
  },
  cancelled: { title: 'Cancelled', body: 'This order was cancelled. Nothing was charged.' },
};

const FREE_FAILED = 'We could not send your order to the printer. We will contact you.';

/** Statuses that change on their own soon: check again. */
const MOVING: ReadonlySet<Status> = new Set(['awaiting_payment', 'paid']);
const POLL_MS = 5000;

export function OrderStatus({
  id,
  paymentRef,
  cancelled,
}: {
  id: string;
  paymentRef: string | null;
  cancelled: boolean;
}) {
  const [order, setOrder] = useState<PublicOrder | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = (next: PublicOrder) => {
      if (stop) return;
      setOrder(next);
      if (MOVING.has(next.status)) timer = setTimeout(() => void poll(), POLL_MS);
    };
    const fail = (error: unknown) => {
      if (!stop)
        setProblem(error instanceof ShopError ? error.message : 'We could not load this order.');
    };
    const poll = () => getOrder(id).then(show, fail);
    // Back from the payment page: confirm once, then show what the server says.
    const first = paymentRef && !cancelled ? confirmOrder(id, paymentRef) : getOrder(id);
    first.then(show, fail);
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [id, paymentRef, cancelled]);

  const text = order ? STATUS_TEXT[order.status] : null;
  return (
    <main className={styles.main}>
      <p className={styles.eyebrow}>Your order</p>
      {problem ? (
        <p role="alert" className={styles.problem}>
          {problem}
        </p>
      ) : null}
      {cancelled ? (
        <p className={styles.note}>You left the payment page. Nothing was charged.</p>
      ) : null}
      {order && text ? (
        <>
          <h1 className={styles.title} data-status={order.status}>
            {text.title}
          </h1>
          <p className={styles.body}>
            {order.free && order.status === 'failed' ? FREE_FAILED : text.body}
          </p>
          <dl className={styles.facts}>
            <div>
              <dt>Print</dt>
              <dd>{order.product.label}</dd>
            </div>
            <div>
              <dt>Price</dt>
              <dd>{order.free ? 'Free, with an invite code' : formatPrice(order.product.price)}</dd>
            </div>
            <div>
              <dt>Ordered</dt>
              <dd>{new Date(order.createdAt).toLocaleString()}</dd>
            </div>
            <div>
              <dt>Order</dt>
              <dd className={styles.id}>{order.id}</dd>
            </div>
          </dl>
          {order.tracking ? (
            <p>
              <a href={order.tracking.url} rel="noopener noreferrer">
                Track your parcel ({order.tracking.carrier})
              </a>
            </p>
          ) : null}
          <p className={styles.note}>Keep this page's link: it is your receipt.</p>
        </>
      ) : problem ? null : (
        <p aria-live="polite">Loading your order…</p>
      )}
      <p>
        <Link href="/editor">Back to the editor</Link>
      </p>
    </main>
  );
}
