# FEOL production integration bundle

This bundle preserves the supplied FEOL storefront HTML and connects its existing UI to the FEOL Supabase project in Mumbai (`ap-south-1`). It includes a separate `/admin.html` control room and Vercel serverless API routes.

## Included

- `index.html` — original FEOL storefront and styling, patched to use the production API rather than browser IndexedDB/demo credentials.
- `admin.html` — separate staff-only control room for orders, product stock/prices, coupons, metrics and JSON export.
- `api/[...path].js` — Supabase Auth, catalogue, coupons, COD order, order history/status and admin API.
- `vercel.json` — Vercel Node function routing configured for Mumbai (`bom1`).
- `setup/owner_bootstrap.sql` — secure owner role assignment after the owner has registered.

## Supabase project

- Region: Mumbai, India (`ap-south-1`)
- Project ref: `vwhwkbxkjclyydafpjaz`
- URL: `https://vwhwkbxkjclyydafpjaz.supabase.co`
- Tables: profiles, staff_roles, products, coupons, orders, order_items, payments, shipments, inventory_movements, audit_logs.
- The eight catalogue entries and two existing coupon codes from the supplied FEOL demo catalogue were seeded into Supabase.
- RLS is enabled. Security-definer routines were moved into a non-exposed `private` schema; the latest Supabase security warning scan returned no warnings.

## Vercel environment variables

`SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` have been added to the existing Vercel project for Preview and Production. The publishable key is a browser-safe public key; no service-role key is placed in the frontend.

## Owner/admin activation

1. Deploy this bundle to the existing Vercel project.
2. Register the owner's account on the storefront and confirm the email.
3. Replace `OWNER_EMAIL_HERE` in `setup/owner_bootstrap.sql` with that exact email and run it in Supabase SQL Editor.
4. Sign in at `/admin.html`. Only users with a `staff_roles` entry can access the admin APIs.

Do not reuse the demo credentials from the original HTML.

## Current payment and fulfilment status

- Cash on Delivery is the only order method enabled in this API.
- UPI/card checkout intentionally returns a disabled response until Razorpay test keys, checkout verification and webhook signature verification are configured and tested.
- Resend email, MSG91 SMS and Shiprocket fulfilment are not active in this bundle yet. Their credentials and sender/domain/template/pickup configuration must be added as server-only Vercel environment variables before those flows are enabled.
- Never put provider secrets in `index.html`, `admin.html`, or browser-visible environment variables.

## Deploy

This is a Vercel project bundle. From this folder, deploy a Preview first, verify account creation, email confirmation, product browsing, COD order creation, stock reservation, customer order history, and staff-only access, then promote the tested deployment to Production. Do not switch the current live FEOL domain until those checks pass.
