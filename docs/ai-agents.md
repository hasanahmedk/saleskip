# AI agents

SaleSkip can run several AI agents on one account. Agents answer
customers on WhatsApp, capture lead details, and hand a conversation to
a person when needed. Manage them on the **AI Agents** page.

## Provider keys

Each agent uses a key you supply. Nothing is billed by SaleSkip.

| Provider | Notes |
|---|---|
| OpenAI | Standard API key |
| Anthropic | Standard API key |
| OpenAI-compatible | Any endpoint that speaks the OpenAI chat API. Set a base URL. |
| Anthropic-compatible | Any endpoint that speaks the Anthropic Messages API (for example MiniMax). Set a base URL. |

Keys are encrypted with `ENCRYPTION_KEY` before they are stored. See
[encryption-key-rotation.md](./encryption-key-rotation.md).

## Responders and specialists

Every agent has a role.

- **Responder**: answers customers directly. These are the agents the
  router picks between.
- **Specialist**: never answers customers directly. A responder calls it
  through the `ask_specialist` tool when it needs that expertise, then
  writes the reply itself. A responder can use up to 5 specialists.

There is no limit on how many specialists an account can have.

## Which agent answers

When a message arrives, SaleSkip picks the first active responder, in
priority order (lowest number first, then oldest), whose rules match.
An agent matches when:

- it serves the number the customer wrote to (empty means every number),
  and
- it has no keyword or tag rules, or the message contains one of its
  keywords, or the contact has one of its tags.

If no agent matches, the account's default agent answers (if enabled and
it serves that number).

## Numbers

Under **Answers on these numbers**, switch on the numbers an agent may
answer on. This section only appears when the account has two or more
numbers. Leave everything off to let the agent answer on every number.
See [whatsapp-numbers.md](./whatsapp-numbers.md).

## Lead capture

With lead capture on, the agent reports what the customer told it. The
server then updates the contact's fields, adds a note, applies a tag and
creates a deal in the pipeline.

## Handoff

An agent can hand a conversation to a person. If a handoff target is set
on the account, the conversation is assigned to that teammate. If not,
every owner, admin and agent is notified instead. The customer's last
message is quoted in the notification.

## Knowledge base

Add FAQs, policies and product notes under **Knowledge**. Agents answer
from that content. Retrieval uses Postgres full-text search, or semantic
search with pgvector when an embeddings key is set.

## MCP servers

An agent can use external tools through the
[Model Context Protocol](https://modelcontextprotocol.io).

1. Add the server once under **Settings → MCP servers** (account level).
   Servers that need sign-in use OAuth.
2. Open an agent and choose which servers it may use (up to 5 per
   agent).

SaleSkip identifies itself to these servers as `SaleSkip`.

## Limits

| Limit | Value |
|---|---|
| Specialists per responder | 5 |
| MCP servers per agent | 5 |
| WhatsApp numbers per account | 10 |

## Troubleshooting

- **Agent does not reply.** Check that the agent is active, that its
  number and keyword rules match, and that the WhatsApp webhook is
  reaching your server. See
  [local-development.md](./local-development.md).
- **"The AI provider took too long to respond".** The call to the
  provider timed out. Check the server's network access to the provider
  and that the base URL is correct.
