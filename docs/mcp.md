# MCP server

SaleSkip ships a [Model Context Protocol](https://modelcontextprotocol.io)
server so you can drive your CRM from AI assistants — Claude Desktop,
Claude Code, Cursor, and any other MCP client — in natural language:

> "How many conversations are still open today?"
> "Show the last five messages with +1 415 555 0123."
> "Send the `order_update` template to that contact."

It lives in [`mcp-server/`](../mcp-server). Build it with `npm install &&
npm run build` in that folder and run `node dist/index.js`, or publish it
to npm under your own scope. Under the hood
it's a thin wrapper over the [public API](./public-api.md), so every
request is authenticated and scoped by your instance exactly like any
other API call.

## Built-in endpoint

SaleSkip also exposes itself as an MCP server over HTTP at
`POST /api/mcp`. It needs no npm package: point an MCP client at
`https://<your-domain>/api/mcp` with the header
`Authorization: Bearer wacrm_live_...`, using an API key from
**Settings → Data & developer**. The key's scopes decide what the client
can do.

Start with the `get_setup_guide` tool. The endpoint can list, create,
update and delete automations and flows, set a flow's status, manage
tags, and list and update AI agents. Drafts may be incomplete;
activating one is validated and returns the issues to fix.

The package described below is a separate wrapper over the public REST
API.

## Quick start

1. Create an API key in the dashboard: **Settings → API keys**. Grant
   only the scopes your assistant needs (a read-only assistant only
   needs the `*:read` scopes).
2. Add the server to your MCP client config:

   ```jsonc
   {
     "mcpServers": {
       "saleskip": {
         "command": "node",
         "args": ["/path/to/saleskip/mcp-server/dist/index.js"],
         "env": {
           "SALESKIP_BASE_URL": "https://crm.example.com",
           "SALESKIP_API_KEY": "wacrm_live_xxxxxxxxxxxxxxxxxxxxxxxx"
         }
       }
     }
   }
   ```

That's **read-only** — the safe default. To let the assistant change
data or send messages, add `"SALESKIP_ENABLE_WRITES": "true"` (and
`"SALESKIP_ENABLE_BROADCASTS": "true"` for mass sends) to `env`.

## What it exposes

- **Reads (always on):** `whoami`, contacts (list/get), conversations
  (list/get), messages (list), broadcast status.
- **Writes (opt-in):** send a message, create/update a contact.
- **Broadcasts (opt-in):** launch a template broadcast — requires an
  explicit `confirm` and is marked destructive.

## Safety

Because sending WhatsApp messages is a real side effect, the server is
**read-only until you opt in**, layered on top of the API key's own
scopes. Give an assistant a read-only key and read-only config and it
physically cannot send anything. See the
[server README](../mcp-server/README.md) for the full tool list and
safety model.
