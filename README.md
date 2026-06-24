# Supabase → Fibery Sync

Insert-only, deduped sync: when a new row is added to your Supabase table,
it's copied to your Fibery "Idea Collector Buffer" table. Existing Fibery
data is never modified or deleted. Includes a debug dashboard to see the
last run, run history, and a button to fire a test row.

## How it works

```
Supabase row INSERT
  → Supabase Database Webhook (HTTP POST)
  → Netlify Function: sync-to-fibery
      1. checks x-webhook-secret header
      2. queries Fibery for an existing entity with the same Row ID (dedupe)
      3. if not found, creates a new entity in Fibery
      4. logs the result to Netlify Blobs
  → Dashboard (public/index.html) polls get-status every 15s to show it
```

## Files

- `netlify/functions/sync-to-fibery.js` — the webhook receiver / sync logic
- `netlify/functions/get-status.js` — returns last run + history (used by the dashboard)
- `netlify/functions/test-trigger.js` — fires a fake test row through the same pipeline, for debugging
- `public/index.html` — the dashboard UI
- `netlify.toml` — build config
- `package.json` — dependency: `@netlify/blobs` (used to persist run logs between invocations)

## Deploy steps

> **Drag-and-drop vs GitHub:** This project has one dependency, `@netlify/blobs`
> (used to persist run logs between function calls — otherwise "last run" data
> would disappear after each request). Netlify's drag-and-drop deploy does
> **not** run `npm install`, it only uploads exactly what you drop. So:
> - **Git-connected deploy (recommended):** push this folder to GitHub, connect
>   the repo in Netlify, and Netlify runs `npm install` automatically on every
>   push. No manual steps after that.
> - **Drag-and-drop:** run `npm install` locally first (creates a `node_modules`
>   folder), then drag the *entire* folder — including `node_modules` — into
>   Netlify. Works, but you'd repeat this manually after every code change.

1. **Push this folder to a new GitHub repo** (or prep it for drag-and-drop as above).

2. **Connect it to Netlify**
   - Netlify → Add new site → Import an existing project → pick the repo.
   - Build settings are already defined in `netlify.toml`, no changes needed.
   - Deploy.

3. **Set environment variables** (Netlify → Site settings → Environment variables):
   - `WEBHOOK_SECRET` — make up any random string, e.g. `openssl rand -hex 16`
   - `FIBERY_API_TOKEN` — from Fibery → Account Settings → API Tokens

4. **Verify/adjust the Fibery type name** in `netlify/functions/sync-to-fibery.js` and `netlify/functions/test-connection.js`:
   ```js
   const FIBERY_DOMAIN = 'sam.fibery.io';
   const FIBERY_TYPE = 'External Sync/Idea Collector Cleaner';
   ```
   This is a best guess based on your Fibery URL
   (`/space/external_sync/database/Idea_collector_cleaner`). Use the
   "Test connections" button on the dashboard to confirm it's correct —
   it will show Fibery's exact error if not, and you just edit these two
   files and redeploy.

5. **Configure the Supabase Database Webhook** (Database → Webhooks):
   - Type: HTTP Request
   - Method: POST
   - URL: `https://supabase-fibery-sync.netlify.app/.netlify/functions/sync-to-fibery`
   - Header: `x-webhook-secret: <same value as WEBHOOK_SECRET above>`
   - Header: `Content-type: application/json`
   - Events: **Insert only** (leave Update/Delete unchecked)

6. **Test it**
   - Open `https://supabase-fibery-sync.netlify.app/` — this is the dashboard.
   - Click "Send test row" — this fires a fake insert through the real pipeline
     without touching your actual Supabase data, and the dashboard will show
     whether it succeeded or what error Fibery returned.
   - Once that works, insert a real test row in Supabase and confirm it appears
     in Fibery and in the dashboard.

## Debugging

The dashboard (`/`) shows:
- **Last run** — full detail of the most recent sync attempt, expanded by default
- **Connection test** — click "Test connections" to ping Fibery directly (shows domain, type, exact URL reached, and raw response) and to check whether a webhook from Supabase has ever been received (since this pipeline only receives pushes from Supabase, it can't "ping" Supabase's API the same way — receiving a webhook is the real connectivity signal)
- **Run history** — last 20 attempts, each with a status badge (success / skipped / error) and an expandable detail block showing the raw Fibery response or error message
- **Send test row** — runs the full sync pipeline on demand, so you don't need a real Supabase event to debug

Common first-run issues:
- **401 Unauthorized in history** → `x-webhook-secret` header on the Supabase webhook doesn't match `WEBHOOK_SECRET` in Netlify.
- **Fibery query/create error mentioning "type not found"** → adjust `FIBERY_TYPE` in `sync-to-fibery.js` to match Fibery's exact internal name, then redeploy.
- **Fibery query/create error mentioning a field name** → check that field names in the `entity` object exactly match Fibery's field names (case-sensitive).

## Notes

- Run logs are stored using **Netlify Blobs**, a free built-in key-value store — no external database needed.
- The dedupe check matches on the **Row ID** field, so it's safe to re-fire the same Supabase row without creating duplicates in Fibery.
- This pipeline never updates or deletes existing Fibery data — by design, per your requirements.
