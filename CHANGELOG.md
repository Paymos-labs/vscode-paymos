# Changelog

All notable changes to the **Paymos — Stablecoin Payments & MCP** VS Code extension (`paymos-vscode`) will be documented in this file.

## [Unreleased]

## [1.0.2] - 2027-01-01

- fix(plugins): add missing CIs, restore 4 PyPI auto-triggers, harden 21 lockfile-less JS/TS workflows

## [1.0.1] - 2026-12-31

- fix(ecosystem): fix lockfile-less CI workflows, dynamic SemVer assertions, and canonical contract SHA-256 across 25 Tier-2 mirrors

## [1.0.0] - 2026-12-30

- fix(plugins,sdks): harden webhook env parity, retry storms, SSRF, redirects & release scripts (Waves 3-10)

## [0.1.0] - 2026-12-05

### Added

- Native VS Code MCP server definition provider (`paymos.mcp`) registering the remote OAuth 2.1 Paymos Merchant MCP endpoint (`https://app.paymos.io/connect/merchant-mcp`) by default.
- Opt-in local stdio MCP modes (`paymos.mcp.enableLocalStdio`): zero-secret `connect` bridge (`npx -y @paymos/mcp connect`) and `sandbox` mode via `PAYMOS_CREDENTIALS_FILE`, with Windows `cmd /d /c npx` support and zero secret settings.
- Offline HMAC-SHA256 webhook signature verification command (`paymos.verifyWebhookSignature`) for the canonical `X-Webhook-Signature` header with dual-`v1=` secret rotation support, duplicate-`t=` rejection, and 300-second tolerance checks.
- Helper commands: `paymos.openDocs`, `paymos.openSandbox`, and `paymos.copyMcpConfig`.
- Official Paymos SDK snippet packs for 8 languages (`typescript`/`javascript`, `python`, `php`, `csharp`, `go`, `java`, `ruby`, `rust`).
