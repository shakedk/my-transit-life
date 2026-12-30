# Shop: research and design

Status 2026-12-30: research is done. The code is provider-neutral and uses fake providers until the
owner picks real ones (questions at the end). Nothing takes money yet.

## Research summary (2026-12-30)

Sources are listed at the end; facts marked _unverified_ need a check.

### Payments for a seller in Israel

| Option                                                 | Works for Israel              | Hosted page + webhook                    | Cost                                                                   | Main risk                                                        |
| ------------------------------------------------------ | ----------------------------- | ---------------------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------- |
| **PayPal Checkout** (Orders v2)                        | Yes                           | Buttons or redirect to PayPal; webhooks  | 3.4% + ₪1.20, +1–2% cross-border, + currency conversion                | Funds held on new accounts; no card fields on our page in Israel |
| Grow (Meshulam)                                        | Yes (Israeli)                 | `createPaymentProcess` page; `notifyUrl` | ₪59–69/month + 0.75% + 3.5% foreign cards                              | USD/EUR _unverified_; Hebrew-first                               |
| PayPlus, Cardcom, Tranzila                             | Yes (Israeli)                 | Hosted page + callback                   | Prices not public                                                      | Docs and sandbox _unverified_                                    |
| Stripe                                                 | **No** (Israel not supported) | Best Checkout                            | Only via a US company (Stripe Atlas $500 + $100/year + US tax filings) | Two tax systems                                                  |
| Paddle, Lemon Squeezy, FastSpring (merchant of record) | —                             | —                                        | —                                                                      | **No physical goods**                                            |

No print partner can take the payment for us (Printful's Quick Stores are US-only).

### Print partners (API, no store platform needed)

|                               | Printful                                                 | Prodigi                                      | Gelato                               |
| ----------------------------- | -------------------------------------------------------- | -------------------------------------------- | ------------------------------------ |
| Sandbox                       | No (draft orders, never confirmed in tests)              | Yes                                          | Test orders                          |
| File                          | PNG/JPG by URL, ≤ 200 MB, ≤ 20,000 px a side; **no PDF** | JPG/PNG/PDF by URL, ≤ 100 MB                 | JPG/PNG/PDF by URL                   |
| Sizes that match our A-series | 21×30 (≈ A4), A2, A1                                     | Many; A-sizes _unverified_                   | Many                                 |
| Paper                         | Enhanced matte; framed option                            | 200 gsm giclée, fine art, Hahnemühle; frames | 170/200 gsm; frames                  |
| Ships to Israel               | Yes ("Worldwide" rate)                                   | Worldwide (Israel not named)                 | 200+ countries (Israel _unverified_) |
| Price, 50×70 matte            | $13.75 + shipping ($4.99 US, $5.79 EU, $11.99 IL)        | Needs an account                             | Needs an account                     |

All partners make us responsible for third-party rights in the print. The poster prints the
credits the map and data licenses ask for.

### Bot protection

Cloudflare Turnstile: free, no Cloudflare proxy needed, one server call (`siteverify`). Firebase App
Check bills each token refresh above 10,000 a month and is meant for direct Firestore access, which
we do not have. **Choice: Turnstile** on order creation, plus the existing rate limits.

### Tax (ask an accountant)

Osek patur (VAT-exempt) up to ₪122,833 a year (2026); VAT 18%. A print made and shipped abroad by a
foreign partner may be outside the scope of Israeli VAT, not a zero-rated export. Ask before the
first sale.

## Design

The shop adds no accounts. An order is a record on the server with an unguessable id (128 random
bits). The order page `/order/<id>` is the buyer's receipt and status; whoever has the link can see
the status, and nothing else (no address, no email).

### Flow

1. **Quote.** The buyer opens "Order a print" and picks a product (size, paper). The browser shows
   the price from `GET /api/shop/products` (prices live on the server, in one table).
2. **Check.** `POST /api/shop/orders` with the product, the poster's network ids and a Turnstile
   token. The server checks the token, the product, and each network's data license (commercial
   use and derived products must not be "no"). It stores the order (`awaiting_file`) and answers an
   upload URL.
3. **Print file.** The browser renders the print file at the product's size and dpi (the existing
   export: PNG, 300 dpi, with bleed when the partner asks for it) and uploads it to the URL. The
   server checks the file's type, size and pixel size against the product (`file_ready`).
4. **Pay.** `POST /api/shop/orders/<id>/checkout` creates the payment with the provider and answers
   its hosted-page URL. The buyer pays there and gives the shipping address and email.
5. **Paid.** The provider's webhook (or the return to `/order/<id>` for PayPal's capture) marks the
   order `paid`. The server reads the shipping address from the provider.
6. **Print.** The server sends the order to the print partner: file URL, product, address
   (`submitted`). The partner's webhook moves it to `shipped` with tracking, or `failed`.

The server, never the browser, sets every price and status. Webhooks are verified (signature or a
call back to the provider) and are idempotent: the same event twice changes nothing.

### Parts

- `src/shop/` (shared): `Order`, `Product`, money and status types (Zod), the status rules.
- `src/server/shop/`: the product table, `OrderStore` (in memory now; Firestore later),
  `PaymentProvider` and `PrintPartner` interfaces with fake versions, `PrintFileStore` (in memory
  now; a Cloud Storage bucket later), the license check, the Turnstile check, and the API routes.
- `SHOP_ENABLED=1` turns the routes and the "Order a print" button on. Off by default, so production
  does not change until launch.

### Before launch

- Owner answers below; real provider adapters (one PR each).
- Cloud resources (owner approves each): Firestore database for orders, Cloud Storage bucket for
  print files (with a lifecycle rule), provider secrets in Secret Manager, the Turnstile site key.
- Terms of Use, Privacy Policy and Credits pages are live and linked from checkout.
- Order emails: the print partner's shipping emails (white-label) at first; our own later.
- A test order end to end in the providers' sandboxes, then one real order.

## Questions for the owner

1. **Payment provider.** _Recommended: PayPal Checkout_ (works in Israel today, no setup cost,
   hosted page). Alternatives: Grow (Israeli, monthly fee, foreign-card fee); Stripe through a US
   company (best checkout, $500 + yearly costs + US filings).
2. **Print partner.** _Recommended: Printful_ (public prices, A4/A2/A1-like sizes, ships to Israel,
   PNG by URL). Alternative: Prodigi (real sandbox, PDF with bleed, fine-art papers; prices need an
   account).
3. **Launch products and prices.** _Assumption meanwhile:_ unframed matte posters in three sizes
   that match our A-series: A4 (21×30), A2 and A1; one price per size, shipping included, in USD.
   The owner sets the prices.
4. **Tax status.** Osek patur or osek murshe; VAT on prints made and shipped abroad. Ask an
   accountant before the first sale.

## Sources (read 2026-12-30)

- Stripe countries: https://stripe.com/global · Stripe Atlas: https://stripe.com/atlas
- Paddle AUP: https://paddle.com/support/aup/ · Lemon Squeezy prohibited products:
  https://docs.lemonsqueezy.com/help/getting-started/prohibited-products
- PayPal Israel fees: https://www.paypal.com/il/webapps/mpp/merchant-fees · Advanced card fields
  eligibility: https://developer.paypal.com/docs/checkout/advanced/eligibility
- Grow fees: https://grow.business/fees · Grow sandbox:
  https://developers.grow.business/reference/testing-environment · PayPlus:
  https://docs.payplus.co.il/reference/generate-paymetpage
- Printful API: https://developers.printful.com/docs/ · file limits:
  https://support.printful.com/hc/en-us/articles/41396495537553 · shipping:
  https://www.printful.com/shipping · Quick Stores (US only):
  https://help.printful.com/hc/en-us/articles/15045592337180
- Prodigi API FAQ: https://www.prodigi.com/faq/print-api/ · terms:
  https://www.prodigi.com/terms-and-conditions/
- Gelato webhooks: https://developers.gelato.com/docs/webhooks · API terms:
  https://www.gelato.com/legal/api-terms
- Turnstile: https://developers.cloudflare.com/turnstile/ · plans:
  https://developers.cloudflare.com/turnstile/plans/ · reCAPTCHA pricing:
  https://cloud.google.com/recaptcha/pricing
- Osek patur limit: https://www.kolzchut.org.il/he/עוסק_פטור · zero-rated VAT:
  https://cpa-dray.com/en/blog/zero-rate-vat-israel/
