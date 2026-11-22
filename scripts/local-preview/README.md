# Full local review

- Website http://127.0.0.1:8038/
- Admin http://127.0.0.1:8038/admin/

Admin signs in automatically using a dummy local-only token. A yellow banner identifies the review environment. Sample products, orders, analytics and both ticket categories are included. Forms and admin edits use isolated local D1/R2 storage and the actual store/analytics API code. Changes persist within this local preview session.

All Worker provider requests are intercepted: Stripe payments/refunds, Resend email, Shippo postage and Discord alerts are simulated. Unknown external Worker requests are blocked. USB flashing is disabled in the review client. Public documentation/CDN/image resources may still load normally in the browser.

The preview client is injected by the local Python server only. Public HTML does not reference it. The dedicated Wrangler configuration has dummy IDs and test values, and uses `--local`; it never loads production secrets or databases. Do not deploy this wrapper.

## Start / restart

From the repository root, in separate terminals:

```powershell
npx --no-install wrangler dev --local --config scripts/local-preview/wrangler.toml --persist-to .tmp/review-state-v1 --port 8788 --ip 127.0.0.1 --no-show-interactive-dev-session
```

```powershell
python scripts/preview_site.py --port 8038
```

The currently prepared demo data is already imported. `seed.py` builds fresh `.tmp/preview-store.sql` and `.tmp/preview-analytics.sql` files for importing into a **new local state directory**; importing them into an existing populated database will conflict. Always use `--local`, this preview configuration and a dedicated local persistence directory. No reset command deletes production or local files.

The example orders include today's `01` and `02` references, plus a historical legacy reference. New simulated orders continue the daily sequence.
