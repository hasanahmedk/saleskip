# Local development

## Prerequisites

- Node 22.12 or newer
- Docker
- The [Supabase CLI](https://supabase.com/docs/guides/cli)

## Database

```bash
supabase start      # local Postgres, Auth, Storage
supabase db reset   # apply every migration in supabase/migrations
```

`supabase start` prints the API URL and keys. Copy them into
`.env.local` (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
`SUPABASE_SERVICE_ROLE_KEY`).

To apply one new migration to a running local database:

```bash
docker exec -i supabase_db_wacrm psql -U postgres -v ON_ERROR_STOP=1 < supabase/migrations/<file>.sql
```

The container name depends on the Supabase project id in
`supabase/config.toml`.

## Run the app

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open <http://localhost:3000>. Create an account on the sign-up page. To
read the confirmation email locally, open Supabase's Mailpit inbox
(usually <http://localhost:54324>).

## Receiving WhatsApp messages locally

Meta can only call a public HTTPS URL, so a local app needs a tunnel.

```bash
cloudflared tunnel --protocol http2 --url http://localhost:3000
```

Use `--protocol http2` if the default QUIC connection is blocked on your
network. The command prints a `https://<random>.trycloudflare.com` URL.

In the Meta developer dashboard (**WhatsApp → Configuration**):

- **Callback URL**: `https://<random>.trycloudflare.com/api/whatsapp/webhook`
- **Verify token**: the token saved in SaleSkip under Settings → WhatsApp

Quick tunnel URLs change every time the tunnel restarts, so update the
callback URL in Meta each time. A named Cloudflare tunnel keeps a stable
hostname.

If messages stop arriving, check these in order:

1. The tunnel process is running and reports a ready connection.
2. The tunnel hostname resolves and
   `curl https://<host>/api/whatsapp/webhook` returns a response.
3. Meta's callback URL matches the tunnel's current hostname.
4. The dev server log shows a `POST /api/whatsapp/webhook` when you send
   a message.

## Tests

```bash
npm run typecheck
npm test
```

`npm test` runs all Vitest suites, including a check that every
translation file has the same keys.

## Notes

- Run one dev server at a time. Several Next.js servers use a lot of CPU
  and memory.
- `.env.*` files other than `.env.example` are ignored by git.
