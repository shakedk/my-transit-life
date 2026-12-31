// The Privacy Policy (Markdown, rendered by markdown.tsx). A DRAFT: a lawyer must check it before
// launch, and the owner fills the [BRACKETED] placeholders (docs/v2/QUESTIONS.md).

export const PRIVACY = `# Transit Life Privacy Policy

Effective date: [EFFECTIVE DATE]

## 1. Who we are

Transit Life is a web app at transitlife.co. [OWNER LEGAL NAME], an individual in Israel, operates it. [OWNER LEGAL NAME] is the controller of your personal data.

Contact: [CONTACT EMAIL]. Address: [ADDRESS].

## 2. What we collect

### When you use the app

You do not need an account. We have no sign-in.

Your posters stay in your own browser (IndexedDB). Your uploaded images also stay in your browser. We do not send them to our server.

Our server keeps standard request logs. These logs include your IP address, the time, the requested page and your browser type. Google Cloud Logging stores these logs. We use them for security and to stop abuse.

Our server keeps short-lived caches and rate limits in memory only.

When you search for a place, our server receives the search text. When you load transit lines, our server receives the map area.

### Usage statistics (analytics)

We count how people use the app, so we can make it better. For example: which places people choose, which lines and styles they add, and whether an export or order works. We send only a short list of fixed events. We do not record what you type, your posters, your name, your email or your address.

Each visit gets a random number that stays only in the memory of your browser tab. It goes away when you close or reload the page. We do not use cookies or browser storage for this, and we cannot tell when you come back.

Your browser sends the events to our server. Our server sends them to PostHog (in the EU) without your IP address. If your browser sends "Do Not Track" or "Global Privacy Control", we send nothing.

### When you order a print (when the shop is open)

We collect:

- your name, email, phone and shipping address;
- the order details and price;
- the print file, which includes your poster and your images.

[PAYMENT PROVIDER] collects your payment data. We never see your full card number.

## 3. What we do not collect

- Our server does not set cookies.
- We do not show ads.
- Our analytics uses no cookies, no stored identifiers and no IP addresses (see "Usage statistics").
- We do not sell your personal data.

## 4. Why we use your data

- **Logs:** to keep the app secure and stop abuse. Legal basis (GDPR): our legitimate interests.
- **Usage statistics:** to learn which parts of the app work and improve them. Legal basis (GDPR): our legitimate interests. [Lawyer: confirm no consent is needed for cookieless, IP-free analytics.]
- **Orders:** to make, send and support your order. Legal basis (GDPR): performance of a contract.
- **Order records:** to meet tax and accounting laws. Legal basis (GDPR): legal obligation.

## 5. Who receives your data

- **Google Cloud** (Firebase App Hosting, Cloud Run, Cloud Logging, Firestore) hosts our server, logs and order database. Google receives all data that goes through our server.
- **Transitland / Interline Technologies** receives the map area and search text. Our server does not send personal data.
- **Geoapify** receives the place search text. Our server does not forward your IP address.
- **PostHog** (EU cloud) receives the usage events from our server, with the random visit number and without your IP address.
- **OpenFreeMap** sends map tiles straight to your browser from tiles.openfreemap.org. For this reason, OpenFreeMap sees your IP address and normal request data.
- **Cloudflare Turnstile** (when the shop is open) protects checkout from bots. It processes some technical data from your browser.
- **[PAYMENT PROVIDER]** (when the shop is open) receives your payment data and shipping address.
- **[PRINT PARTNER]** (when the shop is open) receives the print file, your name, shipping address, email and phone. It uses them to print and deliver your poster.

We serve fonts from our own server. We give data to authorities only when the law requires it.

## 6. International transfers

Our server runs in the Google Cloud europe-west4 region (Netherlands, EU). Some suppliers are in the United States, the EU or the United Kingdom. Your data can go to these countries.

The European Commission recognizes Israel as a country with adequate data protection. For transfers to other countries, we rely on legal safeguards, such as Standard Contractual Clauses. [Lawyer: confirm the safeguard for each supplier.]

## 7. How long we keep data

- **Request logs:** [30 days — check Cloud Logging retention setting].
- **Memory caches and rate limits:** minutes to hours. They go away on restart.
- **Usage statistics:** 12 months, then deleted.
- **Order records:** 7 years, for tax and accounting laws in Israel. [check with accountant]
- **Print files:** [period — set a shorter period if possible].

## 8. Your rights

### Under Israeli law

Under the Israeli Privacy Protection Law, 1981, you can:

- ask to see the personal data we hold about you;
- ask us to correct or delete data that is wrong, incomplete or not clear.

You can complain to the Privacy Protection Authority in Israel.

### Under the GDPR (if you are in the EU or EEA)

You can ask us to:

- give you access to your personal data;
- correct your data;
- delete your data;
- limit how we use your data;
- give you your data in a portable form;
- stop using your data (objection), when we rely on legitimate interests.

You can complain to the data protection authority in your country.

### How to ask

Send an email to [CONTACT EMAIL]. We will reply within one month. We cannot access posters in your browser. To delete them, clear your browser data.

Some laws require us to keep order records. We cannot delete these records before the legal period ends.

## 9. Children

The app is for a general audience. The shop is only for people aged 18 or older. We do not knowingly collect data from children. If you think a child sent us data, contact us. We will delete it.

## 10. Security

We use HTTPS for all connections. We keep only the data we need. Only we can access order data. No system is fully secure.

## 11. Changes

We can change this policy. We will show the new effective date at the top.

## 12. Contact

Send privacy questions to [CONTACT EMAIL].
`;
