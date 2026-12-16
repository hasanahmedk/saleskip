# Several WhatsApp Business Accounts on one SaleSkip deployment

Issue #500 asked how one deployment can serve accounts whose numbers
belong to different WhatsApp Business Accounts (WABAs). WABAs are
already per account. The Meta *App* can be too: `META_APP_SECRET` /
`META_APP_ID` are the deployment-wide defaults, and each account may
store its own App ID and App Secret in Settings → WhatsApp. This page
walks through the three setups.

## What is per account and what is per deployment

| Value | Lives in | Scope |
| --- | --- | --- |
| Phone Number ID, WABA ID, access token, verify token, two-step PIN | `whatsapp_config` (one row per SaleSkip account, token encrypted) | per account |
| Meta App ID (optional) | `whatsapp_config.app_id` | per account |
| Meta App Secret (optional) | `whatsapp_config.app_secret` (encrypted like the token, never returned by the API) | per account |
| Webhook callback URL | your Meta App → WhatsApp → Configuration | per Meta App |
| `META_APP_SECRET` | server environment | per deployment — **may list several**; fallback for accounts without their own secret |
| `META_APP_ID` | server environment | per deployment — single value; fallback for accounts without their own app id |

Meta signs every webhook delivery with the secret of the App the WABA
is subscribed to. SaleSkip checks that signature against the secret that
belongs to the account owning each change in the delivery (next
section), then processes only the changes that verified.

## How a webhook delivery is verified

The signature check happens before the payload is routed, and the
payload is attacker-controlled until it is verified. If SaleSkip accepted a
signature made with *any* account's secret, an admin of account A could
save a secret they know, sign a forged delivery that names account B's
`phone_number_id`, and have B's data written. So verification is scoped
to the owner of what is being claimed:

1. For each `entry[].changes[]` entry SaleSkip finds the owning account:
   the `whatsapp_config` row whose `phone_number_id` equals
   `value.metadata.phone_number_id`; if there is none, the row whose
   `waba_id` equals `entry.id`. Template and other WABA-level events
   (`message_template_*`) are owned by `entry.id` alone.
2. An owner **with its own App Secret** accepts only that secret. An
   owner **without** one, or a change nobody owns, accepts only the
   `META_APP_SECRET` list. An empty list fails closed.
3. A change that references more than one account (for example the
   victim's phone id under the attacker's WABA) must verify under a
   secret acceptable to all of them, which in practice means it is
   dropped.
4. Only the changes whose `X-Hub-Signature-256` verified (constant-time
   HMAC compare) are processed. The rest are dropped and logged by
   count. If nothing verifies the request gets 401.

Nothing is cached: `whatsapp_config` is read on every delivery, so
saving, rotating or clearing an account's secret takes effect on the
next delivery. A stored secret that cannot be decrypted (wrong
`ENCRYPTION_KEY`) makes that account's deliveries fail rather than fall
back to the env secrets.

## Setup A — many accounts, one Meta App, many WABAs (works out of the box)

This is the normal case for an agency or a company with several
brands. Nothing to configure beyond a single-tenant install.

1. Create one Meta App and add the WhatsApp product. Under
   **WhatsApp → Configuration** set the callback URL to
   `https://<your host>/api/whatsapp/webhook` and subscribe to the
   `messages` field. Set `META_APP_SECRET` to this app's secret (or
   enter it per account, as in setup C).
2. For each WABA, make sure the Business portfolio that owns it has
   access to the app (Business Settings → Accounts → WhatsApp accounts →
   Assigned assets, or add the WABA through the app's WhatsApp product).
3. Each SaleSkip account opens Settings → WhatsApp connection and enters
   its own Phone Number ID, WABA ID, a System User access token that
   can manage *that* WABA, a verify token, and (for production numbers)
   the two-step PIN.

On save, SaleSkip verifies the number with the token, registers it
(`POST /{phone_number_id}/register`, PIN required) and subscribes the
WABA to the app (`POST /{waba_id}/subscribed_apps`).
From then on Meta delivers every WABA's events to the one callback URL
and SaleSkip fans them out by `phone_number_id`.

Constraints:

* One phone number can be connected to one SaleSkip account only — the
  route refuses a `phone_number_id` already claimed by another account.
* The **verify token** typed into the Meta App's webhook settings must
  equal the verify token saved by at least one SaleSkip account; the
  handshake (`GET /api/whatsapp/webhook`) accepts any account's token.
  Using the same string in every account keeps this simple.

## Setup B — WABAs under different Meta Apps, secrets in the environment

Sometimes the WABAs cannot share an app: two clients each own their own
Meta App and portfolio, or an existing app cannot be granted access to
another business's WABA. Each app signs webhooks with its own secret,
so SaleSkip needs all of them. This setup keeps every secret in the server
environment; setup C moves them into each account.

1. In **every** Meta App, set the same callback URL
   (`https://<your host>/api/whatsapp/webhook`) and subscribe to
   `messages`. Use a verify token that at least one SaleSkip account has
   saved (see the note above).
2. Set `META_APP_SECRET` to the comma-separated list of all those apps'
   secrets:

   ```
   META_APP_SECRET=secret-of-app-one,secret-of-app-two
   ```

   Whitespace around commas is ignored, empty slots are dropped. A
   delivery is accepted when its `X-Hub-Signature-256` matches **any**
   listed secret; each comparison is constant-time. An empty or
   comma-only value still fails closed — every request is rejected.
3. Each SaleSkip account connects its number exactly as in setup A, using a
   token generated inside the Business portfolio that owns its app.
   The save subscribes the WABA to *that* app (the one the token
   belongs to).

Rotating a secret: add the new one to the list, redeploy, then rotate
in Meta, then remove the old one. Deliveries keep verifying throughout.

## Setup C — a Meta App ID and App Secret per account

Use this when each client brings its own Meta App and you do not want
to edit the server environment (or share one list of secrets across
tenants) every time one is added.

1. In the client's Meta App, set the callback URL to
   `https://<your host>/api/whatsapp/webhook` and subscribe to
   `messages`, with a verify token that account has saved.
2. In SaleSkip, Settings → WhatsApp, next to Phone Number ID / WABA ID,
   enter the **Meta App ID** (digits) and **Meta App Secret** (32 hex
   characters, Meta → App Settings → Basic) and save. The secret is
   encrypted at rest and never shown again; the form only learns that
   one is stored. Leaving the secret blank on a later save keeps the
   stored one. The explicit "remove" action clears both.
3. Nothing else changes: accounts that leave both blank keep using
   `META_APP_SECRET` / `META_APP_ID` from the environment, so setups A
   and B keep working alongside setup C accounts.

What each value does:

* **App Secret** verifies the signature of webhook changes that belong
  to this account, and only those (see "How a webhook delivery is
  verified"). An account with its own secret no longer accepts
  deliveries signed with the env secrets for its phone number, so the
  WABA must be subscribed to the app whose secret was entered.
* **App ID** is used for Meta's Resumable Upload when a message
  template has an image / video / document header (the header sample
  must be an app-scoped upload handle), and for the "WABA subscribed to
  this app" diagnostic. The account's own access token still
  authenticates the upload; the app id only chooses the upload
  namespace. It falls back to `META_APP_ID` when the account has none.

Rotating a per-account secret: rotate it in Meta, then save the new
value in Settings → WhatsApp. It applies from the next delivery, so a
short window of 401s between the two steps is expected; Meta retries
failed deliveries.

Limits worth knowing:

* If two SaleSkip accounts hold the same `waba_id`, WABA-level events
  (template status) for it cannot be verified under either account's
  secret and are dropped. Message deliveries are unaffected because
  `phone_number_id` is unique across accounts.
* Meta's own check that the secret belongs to the app id is not run at
  save time; a wrong secret shows up as 401s on deliveries.

## Checking a multi-WABA deployment

* Settings → WhatsApp connection → **Verify with Meta** runs, per
  account, the per-check diagnostic (`phone_metadata_ok`,
  `waba_subscribed_to_app`, `locally_marked_registered`).
  `waba_subscribed_to_app` false means the save never managed to
  subscribe the WABA to its app — re-enter the token and save again.
* A webhook delivery that is rejected with 401 means no secret
  acceptable for the owning account produced its signature: the
  account's own App Secret if it saved one, otherwise the
  `META_APP_SECRET` list. The WABA is subscribed to an app whose
  secret is not configured where SaleSkip looks for it.
