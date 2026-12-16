# SaleSkip

A self-hosted WhatsApp CRM. Customers message your WhatsApp Business
numbers, AI agents answer and capture leads, and your team takes over in
a shared inbox when a human is needed.

SaleSkip runs on the official WhatsApp Business Cloud API. You own the
code, the database and the data.

> SaleSkip is built on the MIT-licensed open-source project
> [wacrm](https://github.com/ArnasDon/wacrm) by Arnas Donauskas. The
> original licence and copyright notice are kept in [LICENSE](./LICENSE).

## What it does

**Conversations**
- **Shared inbox** with per-conversation assignment, status, notes,
  quick replies and a 24-hour session timer.
- **Several WhatsApp numbers per account** (up to 10). Each thread shows
  which number the customer wrote to, and replies go out from that same
  number. See [docs/whatsapp-numbers.md](./docs/whatsapp-numbers.md).
- **Contacts** with tags, custom fields, CSV import and deduplication.
- **Sales pipelines** as a kanban board, with deals linked to
  conversations. Lanes show an activity progress bar you can click to
  filter.
- **Broadcasts** with Meta-approved templates and delivery tracking.
- **Automations and flows** built in a visual editor: triggers, branches,
  waits, tags and webhooks.

**AI agents**
- **Several agents per account**, each with its own prompt, model and
  rules for when it answers (by number, tag or keyword).
- **Your own provider key**: OpenAI, Anthropic, or any OpenAI-compatible
  or Anthropic-compatible endpoint. Keys are stored encrypted.
- **Specialist agents**. A responder can call a specialist (billing,
  returns, sizing) through `ask_specialist` and use its answer.
- **Lead capture**. Agents write what the customer told them into the
  contact, a note, a tag and a deal.
- **Handoff**. An agent can pass a conversation to a human and the right
  teammates are notified.
- **Knowledge base** the agents answer from.
- **MCP servers**. Connect external tools (account-level) and assign them
  to specific agents. See [docs/ai-agents.md](./docs/ai-agents.md).

**Platform**
- **Team accounts** with roles: owner, admin, agent, viewer.
- **Public REST API** at `/api/v1` with scoped, revocable keys. See
  [docs/public-api.md](./docs/public-api.md).
- **SaleSkip as an MCP server** at `/api/mcp`, so Claude, Cursor and
  other assistants can set up automations, flows and agents. See
  [docs/mcp.md](./docs/mcp.md).
- **Interface languages**: English, Spanish, Portuguese and Korean.
- **Security**: AES-256-GCM encryption for stored tokens, row-level
  security on every table, HMAC-verified webhooks, rate limiting.

## Stack

| Layer | Technology |
|---|---|
| App | Next.js 16 (App Router), React 19, TypeScript |
| Styling | Tailwind CSS 4, BoardUI |
| Data | Supabase: Postgres, Auth, Storage, Realtime |
| Messaging | Meta WhatsApp Cloud API |
| Translations | next-intl |
| Tests | Vitest |

## Quick start

You need Node 22.12 or newer, Docker, and the
[Supabase CLI](https://supabase.com/docs/guides/cli).

```bash
git clone <your-repo-url> saleskip
cd saleskip
npm install
cp .env.example .env.local
supabase start
```

`supabase start` prints a local API URL, an anon key and a service-role
key. Put them in `.env.local`, then add the two secrets the app needs:

```bash
# 64 hex characters, used to encrypt stored tokens
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Set the output as `ENCRYPTION_KEY`, add your `META_APP_SECRET`, and apply
the schema:

```bash
supabase db reset
npm run dev
```

Open <http://localhost:3000>, create an account, and connect a WhatsApp
number in **Settings → WhatsApp**.

Receiving real WhatsApp messages locally needs a public URL for Meta to
call. See [docs/local-development.md](./docs/local-development.md).

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server on port 3000 |
| `npm run build` | Production build |
| `npm start` | Serve the production build |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | ESLint |
| `npm test` | Run all tests once |
| `npm run test:watch` | Tests in watch mode |
| `npm run secrets:reencrypt` | Re-encrypt stored secrets after a key rotation |

Before opening a pull request, run `npm run typecheck && npm test`.

## Project layout

```
src/app/(dashboard)/   Pages: inbox, contacts, pipelines, agents, settings
src/app/api/           Route handlers: whatsapp, ai, v1 (public API), mcp
src/components/        UI, grouped by feature
src/lib/whatsapp/      Meta API client, webhook handling, number selection
src/lib/ai/            Agents, routing, providers, knowledge, MCP client
src/lib/mcp-server/    SaleSkip's own MCP server
messages/              Translations (en, es, pt, ko)
supabase/migrations/   Database schema, applied in order
docs/                  Guides
mcp-server/            Standalone MCP wrapper over the public API
```

## Documentation

| Guide | Covers |
|---|---|
| [Local development](./docs/local-development.md) | Local Supabase, tunnels for webhooks, test accounts |
| [WhatsApp numbers](./docs/whatsapp-numbers.md) | Adding numbers, defaults, how replies pick a number |
| [AI agents](./docs/ai-agents.md) | Agents, routing, specialists, lead capture, MCP servers |
| [MCP server](./docs/mcp.md) | Driving SaleSkip from an AI assistant |
| [Public API](./docs/public-api.md) | REST endpoints and API keys |
| [Docker](./docs/docker.md) | Running with Docker Compose |
| [Multiple WABAs](./docs/multi-waba.md) | Several Meta apps on one deployment |
| [Connection troubleshooting](./docs/whatsapp-connection-troubleshooting.md) | What each save error means |
| [Key rotation](./docs/encryption-key-rotation.md) | Rotating `ENCRYPTION_KEY` |
| [Auth emails](./docs/auth-emails.md) | Confirmation and reset links |

Release notes are in [CHANGELOG.md](./CHANGELOG.md).

## Deploying

SaleSkip runs anywhere Node.js 22 runs. Set the environment variables
from `.env.example`, apply the migrations in `supabase/migrations/` to
your Supabase project, and serve the app over HTTPS (Meta requires it
for webhooks). Your webhook URL is:

```
https://<your-domain>/api/whatsapp/webhook
```

For containers, see [docs/docker.md](./docs/docker.md).

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md). Report security issues
privately, following [.github/SECURITY.md](./.github/SECURITY.md).

## Licence

[MIT](./LICENSE).
