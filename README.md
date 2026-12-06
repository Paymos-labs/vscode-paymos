# Paymos — Stablecoin Payments & MCP for VS Code

> **Install from Visual Studio Marketplace:** [https://marketplace.visualstudio.com/items?itemName=paymos.paymos-vscode](https://marketplace.visualstudio.com/items?itemName=paymos.paymos-vscode)

Official Visual Studio Code extension by **Paymos Labs** for integrating the [Paymos Merchant API](https://paymos.io/docs) in minutes:

- **1-Click Native MCP Server Registration:** Automatically registers the remote **Paymos Merchant MCP** (`https://app.paymos.io/connect/merchant-mcp`, OAuth 2.1) via VS Code's native `mcpServerDefinitionProviders` API (`VS Code >= 1.101`) for GitHub Copilot Agent Mode and MCP-compatible assistants — with zero API secrets in `settings.json`.
- **Optional Local Stdio Bridge & Sandbox Mode:** Opt in to launch `@paymos/mcp connect` (zero-secret local OAuth bridge with offline docs) or `@paymos/mcp` Sandbox mode via `PAYMOS_CREDENTIALS_FILE`, with automatic Windows (`cmd /d /c npx`) support.
- **Offline `X-Webhook-Signature` Verifier:** Verify incoming Paymos HMAC-SHA256 webhook headers (`t=<unix>,v1=<64-hex>[,v1=<64-hex>]`, including dual-`v1=` secret rotation and timestamp-window validation) locally with Node.js `crypto` — zero network calls, zero secret persistence.
- **8-Language Official SDK Snippets:** Ready-to-use snippets for **TypeScript / JavaScript**, **Python**, **PHP**, **C# / .NET**, **Go**, **Java**, **Ruby**, and **Rust**.

---

## About Paymos

Paymos is a custodial payment processor for **4 stablecoins** (**USDT**, **USDC**, **USD1**, **DAI**) and **gold-backed XAUT** across **13 mainnet networks** for deposits (**11 networks** for withdrawals; NEAR and Sui are deposit-only).

- **Fees:** Standard **1.0%** incoming processing fee (high-volume merchants may qualify for a reduced rate of **0.3%** on request). **0% Paymos withdrawal commission** — only the disclosed subsidised network fee applies. No setup fee, no monthly platform fee, and no reserves.
- **Self-serve onboarding:** Start in Sandbox and move to Production in ~10 minutes with passwordless sign-in and no KYC/KYB documents required at sign-up.
- **API key separation:** Payment keys (`pk_test_*` / `pk_live_*`) authorize invoices, refunds, and Payment Channels; Payout keys (`rk_test_*` / `rk_live_*`) authorize balances and withdrawals.
- **Withdrawal security:** Destination address whitelist is **off by default** (opt-in from **Balance** in the Merchant Dashboard); live API payouts require an IP allowlist on the Payout key while the whitelist is off.

---

## Quick Start

1. Install **Paymos — Stablecoin Payments & MCP** (`paymos.paymos-vscode`) from the Visual Studio Code Marketplace.
2. Open GitHub Copilot Chat in **Agent Mode** (or any MCP-aware client in VS Code) — **Paymos Merchant MCP** is automatically available and signs in via OAuth 2.1 in your browser.
3. Type `paymos-` in any supported language file to insert verified SDK snippets, or open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and run any `Paymos:` command.

---

## Commands

| Command | ID | Description |
| --- | --- | --- |
| **Paymos: Verify Webhook Signature (X-Webhook-Signature)** | `paymos.verifyWebhookSignature` | Verifies a Paymos `X-Webhook-Signature` header locally against exact raw payload bytes (supports dual-`v1=` rotation, 300s timestamp tolerance; secret input is masked and never saved or logged). |
| **Paymos: Open Developer Documentation** | `paymos.openDocs` | Opens [https://paymos.io/docs](https://paymos.io/docs). |
| **Paymos: Open Merchant Dashboard & Sandbox** | `paymos.openSandbox` | Opens [https://app.paymos.io](https://app.paymos.io). |
| **Paymos: Copy MCP Client Configuration (.vscode/mcp.json)** | `paymos.copyMcpConfig` | Copies a `.vscode/mcp.json` configuration snippet matching your active `paymos.mcp.*` settings to the clipboard. |

---

## Configuration

No configuration is required for the default remote OAuth 2.1 MCP server. API secrets are **never** stored in VS Code settings.

| Setting | Type | Default | Description |
| --- | --- | --- | --- |
| `paymos.mcp.remoteUrl` | `string` | `"https://app.paymos.io/connect/merchant-mcp"` | Remote Paymos Merchant MCP Streamable HTTP endpoint (OAuth 2.1). |
| `paymos.mcp.enableLocalStdio` | `boolean` | `false` | Opt-in to register an additional local stdio `@paymos/mcp` server alongside the remote server. |
| `paymos.mcp.localStdioMode` | `"connect" \| "sandbox"` | `"connect"` | `"connect"` launches `npx -y @paymos/mcp connect` (zero-secret OAuth bridge); `"sandbox"` launches `npx -y @paymos/mcp` with `PAYMOS_CREDENTIALS_FILE`. |
| `paymos.mcp.credentialsFile` | `string` | `""` | Absolute path to a local Sandbox credentials JSON file (`PAYMOS_CREDENTIALS_FILE`) used only when `localStdioMode` is `"sandbox"`. If left blank in `"sandbox"` mode, the local stdio server is skipped instead of spawning a broken process. |

On Windows (`win32`), local stdio servers automatically launch through `cmd /d /c npx` for reliable process spawning.

---

## SDK Code Snippets (8 Languages)

Type any prefix below in TypeScript, JavaScript, Python, PHP, C#, Go, Java, Ruby, or Rust files:

| Prefix | Action | API Key Scope |
| --- | --- | --- |
| `paymos-init` | Initialize the official Paymos client | Payment (`pk_*`) or Payout (`rk_*`) |
| `paymos-invoice` | Create a hosted invoice with decimal string amount and idempotent `externalOrderId` / `external_order_id` | Payment (`pk_*`) |
| `paymos-webhook` | Verify incoming `X-Webhook-Signature` against raw request bytes | Webhook secret (`whsec_*`) |
| `paymos-channel` | Create a static per-customer Payment Channel and poll its confirmed-deposit feed | Payment (`pk_*`) |
| `paymos-withdrawal` | Read balances and create an idempotent withdrawal | Payout (`rk_*`) |

Official SDK packages covered:

- TypeScript / JavaScript: [`@paymos/sdk`](https://www.npmjs.com/package/@paymos/sdk)
- Python: [`paymos-sdk`](https://pypi.org/project/paymos-sdk/)
- PHP: [`paymos/php-sdk`](https://packagist.org/packages/paymos/php-sdk)
- C# / .NET: [`Paymos`](https://www.nuget.org/packages/Paymos)
- Go: [`github.com/Paymos-labs/go-sdk/v2`](https://github.com/Paymos-labs/go-sdk)
- Java: `io.paymos:paymos-java`
- Ruby: [`paymos`](https://rubygems.org/gems/paymos)
- Rust: [`paymos`](https://crates.io/crates/paymos)

---

## Offline Webhook Signature Verification

Paymos signs every webhook delivery using the canonical **`X-Webhook-Signature`** header:

```text
X-Webhook-Signature: t=<unix-seconds>,v1=<64-hex>[,v1=<64-hex>]
```

The built-in `Paymos: Verify Webhook Signature (X-Webhook-Signature)` command checks:

1. Non-empty signing secret (masked password input; never persisted to settings, state, or logs).
2. Exactly one integer `t=<unix>` timestamp and at least one `v1=<64-hex>` signature (duplicate `t=` values are rejected).
3. Timestamp within the 300-second replay window (`|now - t| <= 300`).
4. Constant-time `HMAC-SHA256(secret, "${t}.${rawBody}")` comparison (`crypto.timingSafeEqual`) accepting any matching `v1=` entry during secret rotation.

---

## Links & Support

- Documentation: [https://paymos.io/docs](https://paymos.io/docs)
- MCP Setup Guide: [https://paymos.io/docs/mcp](https://paymos.io/docs/mcp)
- Merchant Dashboard & Sandbox: [https://app.paymos.io](https://app.paymos.io)
- Source & Issues: [https://github.com/Paymos-labs/vscode-paymos](https://github.com/Paymos-labs/vscode-paymos)
- Support: [support@paymos.io](mailto:support@paymos.io)

## License

MIT — Copyright (c) 2026 Paymos Labs. See [LICENSE](LICENSE).
