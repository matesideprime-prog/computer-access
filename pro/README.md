# computer-access Pro (skeleton)

Commercial edition built on top of the MIT core. This folder is a **starting
point**, not a finished product: it contains the offline license layer so paid
features can be shipped separately from the open-source server.

## Why separate

The core is MIT and stays free. Pro features live in a private package/repo with
a commercial license; this skeleton shows the boundary and the license check.
Never put paid code into the MIT repository.

## Roadmap (suggested order)

1. **Multi-PC dashboard** — one agent per machine, a local web UI to see and
   control them, encrypted transport.
2. **Scheduler and triggers** — cron, file watcher, window/app events, "when
   this happens, do that" workflows.
3. **RPA recorder** — record a human workflow (clicks, keys, waits) and replay it.
4. **OCR / vision** — read text from screenshots and target elements by text.
5. **Enterprise** — roles, policy server, audit export, SSO, signed installers.
6. **Integrations** — 1C, Excel, Google Sheets, Telegram, CRM webhooks.

Suggested pricing (adjust for your market):

| Plan | Price | Includes |
|---|---|---|
| Pro | 1 490 ₽/year | multi-PC, scheduler, RPA, OCR, priority support |
| Team | 4 900 ₽/year / 5 seats | Pro + shared policy, audit export |
| Lifetime | 4 990 ₽ | Pro features, 1 year of updates |
| Support | 4 900 ₽/month | response SLA, setup help, custom scenario |

## License verification

```ts
import { readLicense, requireFeature } from "@computer-access/pro";

const license = readLicense("C:/Users/me/AppData/Roaming/computer-access/license.json");
requireFeature(license, "scheduler");
```

The license is a signed JSON file:

```json
{ "payload": "<base64url>", "signature": "<base64url>" }
```

The payload contains `licensee`, `plan`, `seats`, `issued`, `expires` and
`features`. Verification uses Ed25519 and works offline — no license server,
no phone-home.

### Issuing a license

Keys are generated outside the repository and never committed:

```powershell
node scripts/license-tool.mjs generate
node scripts/license-tool.mjs issue --licensee "Acme LLC" --plan pro --days 365 `
  --features multi-pc,scheduler,rpa,ocr --out license-acme.json
node scripts/license-tool.mjs verify --license license-acme.json
```

The generated key pair lives in `%USERPROFILE%\.computer-access-license\`
(`private.pem`, `public.pem`). **Back up `private.pem`**: without it you cannot
issue licenses. The public key is embedded in `src/license.ts`.

## Build and test

```powershell
cd pro
npm install
npm run build
npm test
```

## Shipping

- Publish the Pro package privately (private npm registry, GitHub Packages, or
  a signed zip).
- Keep the license check in the Pro entry point, not in the MIT core.
- Offer a 14-day trial license with the same tooling.
- For enterprise customers, add an offline activation file and an invoice.

## Legal note

This skeleton is not legal advice. Use a commercial EULA, an invoice/contract
and the tax regime that fits your country (self-employed / sole proprietor).
