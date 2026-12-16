# WhatsApp numbers

An account can connect up to 10 WhatsApp Business numbers. Manage them
in **Settings → WhatsApp**.

## Adding and naming numbers

1. Click **Add number**.
2. Enter the phone number ID, WABA ID and access token from Meta.
3. Save. The number gets a name you can change at any time.

The name you type is the one SaleSkip shows. If you leave it empty,
SaleSkip uses the verified name Meta returns for the number.

## The default number

Exactly one number per account is the default.

- The first number you add becomes the default.
- Removing the default promotes the oldest remaining number.
- **Make default** switches it.

Broadcasts, templates and API sends use the default number.

## How replies pick a number

There is still one conversation per contact. The conversation records the
number the customer last wrote to, and replies go out from that number.
In the inbox:

- each conversation in the list shows a pill with that number's name,
- the thread header shows the same pill after the session timer,
- when there are two or more numbers, a filter above the list narrows
  conversations to one number.

## Agents and numbers

Each AI agent can be limited to certain numbers. See
[ai-agents.md](./ai-agents.md).

## Webhooks

All numbers share one webhook URL:

```
https://<your-domain>/api/whatsapp/webhook
```

The verify token is the one saved in Settings → WhatsApp. If Meta says it
cannot validate the callback URL or verify token, the value typed into
Meta does not match the stored one. Generate a new token in Settings,
save, and paste exactly that value into Meta. See
[whatsapp-connection-troubleshooting.md](./whatsapp-connection-troubleshooting.md).

## Known gaps

- Broadcasts and the public API cannot choose a sending number yet.
- The media proxy uses the default number unless called with
  `?number=<id>`.

## Database

Migration `084_whatsapp_multi_number.sql` allows several rows per
account in `whatsapp_config`, adds `label` and `is_default`, and records
`conversations.whatsapp_config_id`. Migration `085_ai_agent_numbers.sql`
adds `number_ids` to the agent tables.
