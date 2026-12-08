# Billing design — Make It Rain (Phase 2, Stripe)

Status: DESIGN NOTE ONLY. No Stripe code, SDK, keys, or checkout flow exists in
Phase 1. This document records the decisions so Phase 2 builds the right model
the first time.

## Decisions (Dec 7, 2026)

- Charge a small subscription. Launch price: **$2–3/mo, starting at $2 founding**
  (locked for early users). The hosting plan's $5/mo recommendation was
  superseded by Sera's $2 founding price.
- **Discount code for close friends: the subscription is FREE for them.**
  Implementation: a Stripe **promotion code** backed by a **100%-off coupon**.
  Sera hands the code to close friends; they redeem it at signup/checkout and
  pay $0.
- Trial terms and business entity (sole prop vs LLC) still undecided.

## Data model (already in `apps/api/migrations/0001_initial.sql`)

`subscriptions` table, one row per user:

| Column | Purpose |
|---|---|
| `status` | `trialing` / `active` / `past_due` / `canceled` / `comped` |
| `plan_price_cents` | Price before discount (200 = $2/mo founding) |
| `interval` | `month` (yearly TBD) |
| `stripe_customer_id` / `stripe_subscription_id` | Stripe references; NULL for comped users with no Stripe subscription |
| `stripe_promotion_code_id` | The Stripe promotion-code object redeemed, if any |
| `promotion_code` | Human-readable code redeemed (e.g. the friends code) |
| `discount_percent` | 0–100; **100 for the friends code** |
| `current_period_end` | End of the current paid (or comped) period |

## The comped / $0 state — rules for Phase 2

1. **Comped is a first-class status, not a hack.** A user with
   `status = 'comped'` and `discount_percent = 100` has an effective price of
   $0. Access checks MUST treat `comped` exactly like `active`/`trialing`:
   full access to saving, History, and paystub reconciliation.
2. **Two ways to represent it in Stripe** (Phase 2 picks one):
   - (a) No Stripe subscription object at all — the comp is recorded only in
     our DB. Simplest; the user never touches Stripe.
   - (b) A $0 Stripe subscription created with the 100%-off coupon applied.
     Keeps one code path (every subscriber has a Stripe subscription) and lets
     the comp expire or convert later. Preferred if Phase 2 wants uniform
     webhook handling.
3. **Promotion-code redemption flow:** at signup/checkout the user may enter a
   code. The API validates it against Stripe (promotion code → coupon →
   `percent_off = 100`), then creates the subscription as `comped`. The code
   itself must be creatable/revocable by Sera (Stripe dashboard: Coupons →
   Promotion codes). Do NOT hard-code the friends code in the repo.
4. **A comped user must never be dunned.** No invoices, no past-due
   transitions, no card required. If option (b) is chosen, the $0 subscription
   must not generate payment failures.
5. **Upgrading from comped to paid** (if a friend later wants to pay, or the
   comp is revoked): the status moves `comped` → `active` via a normal
   checkout; the promotion code stays recorded for the audit trail.
6. **Sera herself is comped** (owner account — she does not pay for her own
   app). Seed her account as `comped` at launch.

## What Phase 2 must build (Stripe)

- Stripe account setup (Sera: sole prop vs LLC, bank account, identity
  verification — only she can do these).
- Price object(s): $2/mo founding (and the $3/mo step if she raises it).
- 100%-off coupon + promotion code(s) for close friends (created in the
  Stripe dashboard, not in code).
- Checkout (Stripe Checkout or Payment Element) with promotion-code entry.
- Webhook: `checkout.session.completed`, `invoice.paid`,
  `customer.subscription.updated/deleted` → keep `subscriptions` in sync.
- Customer portal for cancel/update-card.
- Access gate: API middleware that allows `trialing` / `active` / `comped`
  and blocks `past_due` / `canceled` (with a grace/read-only state TBD).
- No card stored in our DB, ever. Stripe holds all payment data.
