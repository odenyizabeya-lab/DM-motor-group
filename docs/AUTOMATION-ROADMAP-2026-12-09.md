# DM Motor Group — Automation Roadmap and External Integration Identification
**Date:** 9 December 2026 · **Requirement:** fully automated online dealership (self-service purchase, automated payment, financing, order management, communication, delivery) with **no faked integrations**.

## What already exists and works today (verified in code)
- Self-service showroom: browse, videos, photos, compare, specs, prices, availability (116 published listings; VIN/mileage fields are populated only where the business supplied them — never invented).
- Checkout: vehicle review → customer + delivery details → manual bank transfer with active-account check → unique order reference → receipt upload → admin-verified payment → invoice/receipt PDFs.
- Automated emails (Resend/Brevo via the existing email service) on: order created, receipt received, payment confirmed/rejected.
- 10-stage order tracker backend (`shared/order-stages.js`) with an admin stage endpoint that already notifies by email + in-app notification.
- AI customer assistant grounded in real policies and listing data (`shared/ai-customer.js` rules 1–4: never invent vehicle facts, prices, inspection confirmations).
- Flutterwave card-checkout **code** exists server-side (provider-verified, never trusts redirects) but is dormant: no credentials are configured, and the public checkout offers bank transfer only.

## External integrations that CANNOT go live without the business — exactly what is needed

### 1. Card / online payment gateway — REQUIRED for "full payment by card"
Options (pick one; all need a business account opened by the owner):
- **Stripe** (recommended for a US dealer): open a Stripe account for THANVI HOLDINGS LLC, complete identity/tax verification, provide the restricted **secret key + webhook signing secret** in Admin → Payment Settings. Gives Visa/Mastercard/Amex/Discover + Apple Pay. DM Motor Group cannot open this for you.
- **PayPal Checkout**: business PayPal account + REST app client id/secret + webhook id. (Footer logo is already displayed per owner instruction; checkout correctly says "coming soon" until this exists.)
- **Flutterwave**: the integration code already exists — supply `flutterwave_secret_key` (+ webhook secret) in admin payment settings and enable the provider. Note Flutterwave's US card support/fees differ from Stripe; confirm before relying on it.
Until one is configured with real credentials: **bank transfer remains the only working payment method**, and no payment is ever simulated or auto-marked paid from a receipt upload.

### 2. Financing / lender integration — REQUIRED for real credit decisions
Real US auto lending requires a dealer agreement (e.g. Capital One, Westlake Financial, Credit Acceptance, or local banks/credit unions). No lender exposes a consumer-loan API to a dealer without that contract. What this project builds instead (no fake approvals):
- A full **finance application** system: customer applies at checkout, uploads documents, sees live application status, and can accept/decline **lender-approved terms entered by staff from the actual lender decision**.
- To automate further, the owner must: sign a dealer-lender agreement, then supply the lender's API credentials or portal process. The application records are structured so a future API can consume them.

### 3. Shipping / delivery provider integration — REQUIRED for carrier tracking
Options: Central Dispatch, uShip, Passport Transport, Mishu (US enclosed/open transport marketplaces) — each needs a business account. Until then:
- Checkout offers honest delivery choices (collection / delivery arranged & quoted in writing before dispatch / international shipping on request) with **no invented carrier, price or delivery date**.
- Staff advance the 10-stage tracker only when the event really happened; dispatch stage records carrier + tracking reference entered by staff.

### 4. Inventory sources / feeds — REQUIRED for "automatic inventory"
Manheim / ADESA / Copart dealer accounts or supplier feeds require business licensing and contracts. The AI Discovery system already prepares **drafts only** from licensed stock media and research estimates; real vehicles enter inventory only when the business supplies documents/media and approves them in the editor.

### 5. Business verification items already flagged (unchanged blockers)
- Receiving bank account holder is a personal name (“DONNA MOURRA”) vs the DM Motor Group business identity — confirm authorization or supply the business account before scaling card/large-transfer volume.
- Run `supabase/migrations/00013_vehicle_status_check.sql` once in Supabase SQL Editor.
- Real phone number; per-car VIN/mileage/location/title documents; legal review of policies by US counsel.

## What this build adds without any external account (implemented now)
1. Checkout: delivery-method choice stored on the order; mandatory Terms acceptance; **finance-application payment option** with down-payment + term preference.
2. Financing application lifecycle: submitted → under review → documents requested → lender terms offered (staff-entered) → customer accepts (creates the purchase order for the down payment) / declines. Document uploads stored privately (staff-only viewing). No auto-approval, ever.
3. Honest order tracking: stage derivation fixed (an unpaid order no longer displays “payment confirmed”); customer timeline in My Account shows all 10 stages with real timestamps only; stage moves are monotonic and post-payment stages are blocked until payment is actually verified.
4. Automated communication: in-app notifications + emails on order created, receipt received, payment verified/rejected/refunded, every stage change, and every financing status change (best-effort delivery via the configured Resend/Brevo service; failures are logged, never faked).
5. AI assistant: explicit no-invention rules extended to financing (no promised approvals/rates) and delivery (no invented carriers, costs or dates).
6. Admin: Financing applications page (review queue, document viewing, enter real lender terms); delivery stage progression already present in Orders, now guarded and mirrored locally for parity.
