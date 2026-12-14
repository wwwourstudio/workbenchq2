# Payments (PayPal)

WorkBenchQ takes card payments through PayPal's **Advanced Checkout** hosted card fields: the
checkout shows a WorkBenchQ card form (no PayPal button), card numbers go straight to PayPal, and
charges appear as `PAYPAL *WORKBENCHQ`. With no PayPal secrets set the app stays in preview mode and
nothing is charged.

## What is charged, and the platform's cut

| Flow | Platform fee | Rest |
| --- | --- | --- |
| Memberships (Starter $29, Pro, Lab; monthly or annual) | 100% | Saved card renews each period; upgrades prorated; 3 retries on decline |
| QPU token packs and spot shots | 25% broker fee | 75% booked per QPU company in the ledger (`providers`) |
| QPU resale between users | 5% from the seller | 95% to the seller's balance |
| Kernels of Truth bounties | 10% at release | Held in escrow; 90% to the solver when the SNARK verifies; refunded to the card if the deadline lapses |

Fees live in `src/engine/paymentsCore.ts` (`PLATFORM_FEE_BPS`). Every charge, renewal, release,
refund and payout is a ledger entry in Firestore (`payLedger`); admins see totals at
`GET /api/payments/admin/summary`.

## Code

- `server/payments/paypalClient.ts`: Orders v2, saved-card charges, refunds, Payouts, webhook verification.
- `server/payments/service.ts`: server-side pricing, fulfilment, subscriptions, escrow, holdings, resale book, payouts.
- `server/payments/store.ts`: Firestore collections `payOrders`, `payLedger`, `paySubscriptions`, `payHoldings`, `payListings`, `payWallets`, `payPayouts`, `payPayoutAccounts`, `payWebhookEvents` (server-only; the rules deny clients).
- `server/payments/paymentsRouter.ts`: `/api/payments/*`; webhook at `POST /api/payments/webhook`.
- `src/components/payments/PayPalCardFields.tsx`: the card form. `BillingPanel.tsx`: membership, earnings, payouts, receipts.
- Tests: `server/payments.test.ts` (runs against `server/payments/mockPayPal.ts`).

## Going live: Nathan's checklist

### 1. PayPal Business account
1. Sign in at paypal.com with a **Business** account (upgrade a personal one under Settings if needed) and finish business verification and bank linking.
2. Go to developer.paypal.com > **Apps & Credentials**. Switch the toggle to **Live** and create an app named `WorkBenchQ` (type Merchant).
3. In the app's **Features**, turn on **Advanced Credit and Debit Card Payments** (apply if asked; PayPal reviews it), **Vault / Save payment methods** (needed for renewals), and **Payouts** (needed for solver and seller withdrawals; may need a separate request).
4. Copy the live **Client ID** and **Secret**. Do not paste them anywhere except the secrets screen below.

### 2. Webhook
1. In the same app, open **Webhooks** > **Add webhook**.
2. URL: `https://workbenchq-428459039673.us-east1.run.app/api/payments/webhook` (or your custom domain + `/api/payments/webhook`).
3. Events: `PAYMENT.CAPTURE.COMPLETED`, `PAYMENT.CAPTURE.DENIED`, `PAYMENT.CAPTURE.REFUNDED`, `PAYMENT.CAPTURE.REVERSED`, `VAULT.PAYMENT-TOKEN.CREATED`, and all `PAYMENT.PAYOUTS-ITEM.*` events.
4. Save and copy the **Webhook ID**.

### 3. Secrets (Google hidden keys)
**AI Studio:** open the app > **Settings** (gear) > **Secrets** and add:

| Name | Value |
| --- | --- |
| `PAYPAL_CLIENT_ID` | live Client ID |
| `PAYPAL_CLIENT_SECRET` | live Secret |
| `PAYPAL_WEBHOOK_ID` | Webhook ID |
| `PAYPAL_ENV` | `live` |
| `PAYMENTS_CRON_SECRET` | any long random string (optional, for step 4) |

**Or Cloud Run directly:** console.cloud.google.com > **Security > Secret Manager** > **Create secret** for each of `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID`; then **Cloud Run** > `workbenchq` > **Edit & deploy new revision** > **Variables & Secrets** > **Reference a secret** for each (exposed as an environment variable with the same name), and add a plain variable `PAYPAL_ENV=live`. Grant the service account **Secret Manager Secret Accessor** if prompted.

The service account also needs **Cloud Datastore User** (it already has it if passkeys work). With PayPal on in production, payments refuse to run without Firestore.

### 4. Renewals and refunds schedule (recommended)
The server sweeps every 15 minutes while running. Because Cloud Run can scale to zero, also add
**Cloud Scheduler** > **Create job**: every 15 minutes, `POST https://<your-url>/api/payments/sweep`,
header `x-cron-secret: <PAYMENTS_CRON_SECRET>`.

### 5. Test, then switch
Do steps 1-4 first with the **Sandbox** toggle (sandbox Client ID/Secret/Webhook ID and
`PAYPAL_ENV=sandbox`), buy a plan, a token pack and a bounty with a PayPal sandbox card, then swap to
the live values. The checkout shows "Sandbox" until `PAYPAL_ENV=live`.

### 6. Legal
`/terms.html` and `/privacy.html` name PayPal as the processor and state the fees. Add your legal
business name and a support email before launch, and have a lawyer review them.

## Local development
`PAYMENTS_STORE=memory` keeps the ledger in memory. To try the flow offline, run the mock:
`PAYPAL_CLIENT_ID=test-client PAYPAL_CLIENT_SECRET=x PAYPAL_API_BASE=http://localhost:<mock port>`
(see `server/payments/mockPayPal.ts`; its `/test/approve/:id` stands in for the card fields).
