// /order/<id>: the buyer's receipt and order status (src/shop/OrderStatus.tsx). Private: the
// link is the only key, so search engines must not list it.
import type { Metadata } from 'next';
import theme from '@/editor/ui/theme.module.css';
import { OrderStatus } from '@/shop/OrderStatus';

export const metadata: Metadata = {
  title: 'Your order · Transit Life',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function OrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const ref = typeof query['ref'] === 'string' ? query['ref'].slice(0, 200) : null;
  // PayPal sends the buyer back with `token`; the fake provider with `ref`.
  const token = typeof query['token'] === 'string' ? query['token'].slice(0, 200) : null;
  return (
    <div className={theme.theme} style={{ minHeight: '100dvh', background: 'var(--bg)' }}>
      <OrderStatus id={id} paymentRef={ref ?? token} cancelled={query['cancelled'] === '1'} />
    </div>
  );
}
