import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import {
  buildPaymosMcpDefinitions,
  buildVsCodeMcpJsonSnippet,
  DEFAULT_PAYMOS_MCP_REMOTE_URL,
} from "../src/mcp-definitions";
import {
  PAYMOS_WEBHOOK_SIGNATURE_HEADER,
  verifyPaymosWebhookSignature,
} from "../src/webhook-verifier";

const vscodeMockState = vi.hoisted(() => ({
  getConfiguration: vi.fn(),
  registerMcpServerDefinitionProvider: vi.fn(() => ({ dispose: vi.fn() })),
  onDidChangeConfiguration: vi.fn(() => ({ dispose: vi.fn() })),
  registerCommand: vi.fn(() => ({ dispose: vi.fn() })),
  writeText: vi.fn(async () => undefined),
  showInformationMessage: vi.fn(),
}));

vi.mock("vscode", () => ({
  workspace: {
    getConfiguration: vscodeMockState.getConfiguration,
    onDidChangeConfiguration: vscodeMockState.onDidChangeConfiguration,
  },
  lm: {
    registerMcpServerDefinitionProvider: vscodeMockState.registerMcpServerDefinitionProvider,
  },
  commands: {
    registerCommand: vscodeMockState.registerCommand,
  },
  env: {
    openExternal: vi.fn(),
    clipboard: { writeText: vscodeMockState.writeText },
  },
  window: {
    showInformationMessage: vscodeMockState.showInformationMessage,
    showErrorMessage: vi.fn(),
    showInputBox: vi.fn(),
    showQuickPick: vi.fn(),
  },
  Uri: {
    parse: (value: string) => ({ toString: () => value, raw: value }),
  },
  EventEmitter: class {
    readonly event = vi.fn();
    fire = vi.fn();
    dispose = vi.fn();
  },
  McpHttpServerDefinition: class {
    constructor(
      public readonly label: string,
      public readonly uri: unknown,
    ) {}
  },
  McpStdioServerDefinition: class {
    constructor(
      public readonly label: string,
      public readonly command: string,
      public readonly args: string[],
      public readonly env?: Record<string, string>,
    ) {}
  },
}));

import { activate, readMcpConfig } from "../src/extension";

const PACKAGE_ROOT = fileURLToPath(new URL("..", import.meta.url));

function signPayload(secret: string, timestamp: number, rawBody: string | Buffer): string {
  return createHmac("sha256", secret)
    .update(`${timestamp}.`)
    .update(rawBody)
    .digest("hex");
}

describe("paymos-vscode extension", () => {
  it("registers remote OAuth MCP server only by default", () => {
    const defaults = buildPaymosMcpDefinitions({});
    expect(defaults).toEqual([
      {
        kind: "http",
        label: "Paymos Merchant MCP",
        uri: DEFAULT_PAYMOS_MCP_REMOTE_URL,
      },
    ]);
    expect(defaults).toHaveLength(1);
    expect(defaults[0]?.kind).toBe("http");

    const explicitFalse = buildPaymosMcpDefinitions({
      enableLocalStdio: false,
      remoteUrl: "   ",
    });
    expect(explicitFalse).toEqual(defaults);

    const customRemote = buildPaymosMcpDefinitions({
      remoteUrl: "https://staging.paymos.io/connect/merchant-mcp",
    });
    expect(customRemote).toEqual([
      {
        kind: "http",
        label: "Paymos Merchant MCP",
        uri: "https://staging.paymos.io/connect/merchant-mcp",
      },
    ]);
  });

  it("adds canonical local stdio connect or sandbox server", () => {
    // connect mode on Linux/macOS (default when localStdioMode is omitted)
    const linuxConnect = buildPaymosMcpDefinitions(
      { enableLocalStdio: true },
      "linux",
    );
    expect(linuxConnect).toEqual([
      {
        kind: "http",
        label: "Paymos Merchant MCP",
        uri: DEFAULT_PAYMOS_MCP_REMOTE_URL,
      },
      {
        kind: "stdio",
        label: "Paymos Local MCP Bridge",
        command: "npx",
        args: ["-y", "@paymos/mcp", "connect"],
      },
    ]);

    // connect mode on Windows uses cmd /d /c npx wrapper
    const winConnect = buildPaymosMcpDefinitions(
      { enableLocalStdio: true, localStdioMode: "connect" },
      "win32",
    );
    expect(winConnect).toEqual([
      {
        kind: "http",
        label: "Paymos Merchant MCP",
        uri: DEFAULT_PAYMOS_MCP_REMOTE_URL,
      },
      {
        kind: "stdio",
        label: "Paymos Local MCP Bridge",
        command: "cmd",
        args: ["/d", "/c", "npx", "-y", "@paymos/mcp", "connect"],
      },
    ]);

    // sandbox mode with credentialsFile on Linux
    const linuxSandbox = buildPaymosMcpDefinitions(
      {
        enableLocalStdio: true,
        localStdioMode: "sandbox",
        credentialsFile: " /home/dev/.config/paymos/mcp/credentials.json ",
      },
      "linux",
    );
    expect(linuxSandbox).toEqual([
      {
        kind: "http",
        label: "Paymos Merchant MCP",
        uri: DEFAULT_PAYMOS_MCP_REMOTE_URL,
      },
      {
        kind: "stdio",
        label: "Paymos Local Sandbox MCP",
        command: "npx",
        args: ["-y", "@paymos/mcp"],
        env: {
          PAYMOS_CREDENTIALS_FILE: "/home/dev/.config/paymos/mcp/credentials.json",
        },
      },
    ]);

    // sandbox mode with credentialsFile on Windows
    const winSandbox = buildPaymosMcpDefinitions(
      {
        enableLocalStdio: true,
        localStdioMode: "sandbox",
        credentialsFile: "C:\\paymos\\credentials.json",
      },
      "win32",
    );
    expect(winSandbox).toEqual([
      {
        kind: "http",
        label: "Paymos Merchant MCP",
        uri: DEFAULT_PAYMOS_MCP_REMOTE_URL,
      },
      {
        kind: "stdio",
        label: "Paymos Local Sandbox MCP",
        command: "cmd",
        args: ["/d", "/c", "npx", "-y", "@paymos/mcp"],
        env: {
          PAYMOS_CREDENTIALS_FILE: "C:\\paymos\\credentials.json",
        },
      },
    ]);

    // sandbox mode with empty/whitespace credentialsFile does NOT spawn a broken stdio server
    const missingCreds = buildPaymosMcpDefinitions(
      {
        enableLocalStdio: true,
        localStdioMode: "sandbox",
        credentialsFile: "   ",
      },
      "linux",
    );
    expect(missingCreds).toEqual([
      {
        kind: "http",
        label: "Paymos Merchant MCP",
        uri: DEFAULT_PAYMOS_MCP_REMOTE_URL,
      },
    ]);

    // .vscode/mcp.json helper reflects active definitions cleanly
    const jsonSnippet = JSON.parse(
      buildVsCodeMcpJsonSnippet({ enableLocalStdio: true, localStdioMode: "connect" }, "win32"),
    ) as { servers: Record<string, Record<string, unknown>> };
    expect(jsonSnippet.servers["paymos"]).toEqual({
      type: "http",
      url: DEFAULT_PAYMOS_MCP_REMOTE_URL,
    });
    expect(jsonSnippet.servers["paymos-local"]).toEqual({
      type: "stdio",
      command: "cmd",
      args: ["/d", "/c", "npx", "-y", "@paymos/mcp", "connect"],
    });
  });

  it("verifies valid X-Webhook-Signature including dual-v1 rotation", () => {
    expect(PAYMOS_WEBHOOK_SIGNATURE_HEADER).toBe("X-Webhook-Signature");

    const now = 1_740_000_000;
    const currentSecret = "whsec_current_test_secret_value";
    const oldSecret = "whsec_previous_rotated_secret";
    const rawBody = '{"event_id":"evt_01","event_type":"invoice.paid","version":1,"occurred_at":1740000000,"data":{"invoice_id":"inv_01"}}';

    const currentSig = signPayload(currentSecret, now, rawBody);
    const oldSig = signPayload(oldSecret, now, rawBody);

    // Single v1= signature
    const singleResult = verifyPaymosWebhookSignature({
      secret: currentSecret,
      signatureHeader: `t=${now},v1=${currentSig}`,
      rawBody,
      nowSeconds: now,
    });
    expect(singleResult).toEqual({ valid: true, timestamp: now });

    // Dual v1= rotation header: old first, current second
    const rotatedSecond = verifyPaymosWebhookSignature({
      secret: currentSecret,
      signatureHeader: `t=${now},v1=${oldSig},v1=${currentSig}`,
      rawBody,
      nowSeconds: now,
    });
    expect(rotatedSecond).toEqual({ valid: true, timestamp: now });

    // Dual v1= rotation header: matching old secret still accepted during grace window
    const rotatedFirst = verifyPaymosWebhookSignature({
      secret: oldSecret,
      signatureHeader: `t=${now},v1=${oldSig},v1=${currentSig}`,
      rawBody,
      nowSeconds: now,
    });
    expect(rotatedFirst).toEqual({ valid: true, timestamp: now });

    // Uppercase hex & exact boundary within 300s tolerance + UTF-8 Buffer payload
    const utf8Body = Buffer.from('{"note":"Платёж €49.95"}', "utf8");
    const utf8Sig = signPayload(currentSecret, now - 300, utf8Body).toUpperCase();
    const boundaryResult = verifyPaymosWebhookSignature({
      secret: currentSecret,
      signatureHeader: `t=${now - 300},v1=${utf8Sig}`,
      rawBody: utf8Body,
      nowSeconds: now,
    });
    expect(boundaryResult).toEqual({ valid: true, timestamp: now - 300 });
  });

  it("rejects tampered, malformed, duplicate-t, and stale signatures without leaking secret", () => {
    const now = 1_740_000_000;
    const secret = "whsec_super_sensitive_must_never_leak_998877";
    const rawBody = '{"event_id":"evt_02","event_type":"invoice.paid","data":{"amount":"10.00"}}';
    const validSig = signPayload(secret, now, rawBody);

    // Empty secret
    const emptySecret = verifyPaymosWebhookSignature({
      secret: "   ",
      signatureHeader: `t=${now},v1=${validSig}`,
      rawBody,
      nowSeconds: now,
    });
    expect(emptySecret.valid).toBe(false);
    if (!emptySecret.valid) {
      expect(emptySecret.reason).toBe("empty_secret");
    }

    // Malformed header (missing t=, missing v1=, garbage)
    for (const badHeader of ["", `v1=${validSig}`, `t=${now}`, "not-a-header", `t=abc,v1=${validSig}`]) {
      const res = verifyPaymosWebhookSignature({
        secret,
        signatureHeader: badHeader,
        rawBody,
        nowSeconds: now,
      });
      expect(res.valid).toBe(false);
      if (!res.valid) {
        expect(res.reason).toBe("malformed_header");
        expect(res.message).not.toContain(secret);
      }
    }

    // Duplicate t= MUST be rejected as malformed_header
    const duplicateTimestamp = verifyPaymosWebhookSignature({
      secret,
      signatureHeader: `t=${now},t=${now},v1=${validSig}`,
      rawBody,
      nowSeconds: now,
    });
    expect(duplicateTimestamp.valid).toBe(false);
    if (!duplicateTimestamp.valid) {
      expect(duplicateTimestamp.reason).toBe("malformed_header");
      expect(duplicateTimestamp.message).not.toContain(secret);
    }

    // Timestamp skewed by 600s (past & future)
    const stalePastSig = signPayload(secret, now - 600, rawBody);
    const stalePast = verifyPaymosWebhookSignature({
      secret,
      signatureHeader: `t=${now - 600},v1=${stalePastSig}`,
      rawBody,
      nowSeconds: now,
    });
    expect(stalePast.valid).toBe(false);
    if (!stalePast.valid) {
      expect(stalePast.reason).toBe("timestamp_skew");
      expect(stalePast.message).not.toContain(secret);
    }

    const staleFutureSig = signPayload(secret, now + 600, rawBody);
    const staleFuture = verifyPaymosWebhookSignature({
      secret,
      signatureHeader: `t=${now + 600},v1=${staleFutureSig}`,
      rawBody,
      nowSeconds: now,
    });
    expect(staleFuture.valid).toBe(false);
    if (!staleFuture.valid) {
      expect(staleFuture.reason).toBe("timestamp_skew");
      expect(staleFuture.message).not.toContain(secret);
    }

    // Tampered payload
    const tampered = verifyPaymosWebhookSignature({
      secret,
      signatureHeader: `t=${now},v1=${validSig}`,
      rawBody: '{"event_id":"evt_02","event_type":"invoice.paid","data":{"amount":"9999.00"}}',
      nowSeconds: now,
    });
    expect(tampered.valid).toBe(false);
    if (!tampered.valid) {
      expect(tampered.reason).toBe("signature_mismatch");
      expect(tampered.message).not.toContain(secret);
    }

    // Non-64-hex v1 value
    const shortHex = verifyPaymosWebhookSignature({
      secret,
      signatureHeader: `t=${now},v1=deadbeef`,
      rawBody,
      nowSeconds: now,
    });
    expect(shortHex.valid).toBe(false);
    if (!shortHex.valid) {
      expect(shortHex.reason).toBe("signature_mismatch");
      expect(shortHex.message).not.toContain(secret);
    }
  });

  it("validates marketplace manifest, 256x256 PNG icon, snippets, X-Webhook-Signature, and zero personal leaks", () => {
    const pkgRaw = readFileSync(join(PACKAGE_ROOT, "package.json"), "utf8");
    const pkg = JSON.parse(pkgRaw) as {
      name: string;
      displayName: string;
      publisher: string;
      version: string;
      license: string;
      icon: string;
      main: string;
      engines: { vscode: string };
      repository: string | { url: string };
      dependencies?: Record<string, string>;
      contributes: {
        mcpServerDefinitionProviders: Array<{ id: string; label: string }>;
        commands: Array<{ command: string; title: string }>;
        configuration: {
          properties: Record<string, { type: string; scope?: string; default: unknown }>;
        };
        snippets: Array<{ language: string; path: string }>;
      };
    };

    expect(pkg.name).toBe("paymos-vscode");
    expect(pkg.displayName).toBe("Paymos — Stablecoin Payments & MCP");
    expect(pkg.publisher).toBe("paymos");
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(pkg.license).toBe("MIT");
    expect(pkg.icon).toBe("assets/icon.png");
    expect(pkg.main).toBe("./dist/extension.js");
    expect(pkg.engines.vscode).toBe("^1.101.0");
    expect(Object.keys(pkg.dependencies ?? {})).toHaveLength(0);

    const repoUrl = typeof pkg.repository === "string" ? pkg.repository : pkg.repository.url;
    expect(repoUrl).toBe("https://github.com/Paymos-labs/vscode-paymos");

    expect(pkg.contributes.mcpServerDefinitionProviders).toEqual([
      { id: "paymos.mcp", label: "Paymos Merchant MCP" },
    ]);

    const commandIds = pkg.contributes.commands.map((item) => item.command);
    expect(commandIds).toEqual([
      "paymos.verifyWebhookSignature",
      "paymos.openDocs",
      "paymos.openSandbox",
      "paymos.copyMcpConfig",
    ]);

    const configProps = pkg.contributes.configuration.properties;
    expect(Object.keys(configProps).sort()).toEqual([
      "paymos.mcp.credentialsFile",
      "paymos.mcp.enableLocalStdio",
      "paymos.mcp.localStdioMode",
      "paymos.mcp.remoteUrl",
    ]);
    expect(configProps["paymos.mcp.remoteUrl"]?.default).toBe(DEFAULT_PAYMOS_MCP_REMOTE_URL);
    expect(configProps["paymos.mcp.enableLocalStdio"]?.default).toBe(false);
    expect(configProps["paymos.mcp.localStdioMode"]?.default).toBe("connect");
    expect(configProps["paymos.mcp.credentialsFile"]?.default).toBe("");
    for (const key of Object.keys(configProps)) {
      expect(key).not.toMatch(/secret|password|token|apiKey/i);
      expect(configProps[key]?.scope, `${key} must be application-scoped`).toBe("application");
    }

    // Verify 256x256 PNG icon
    const iconBytes = readFileSync(join(PACKAGE_ROOT, pkg.icon));
    expect(iconBytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(iconBytes.readUInt32BE(16)).toBe(256);
    expect(iconBytes.readUInt32BE(20)).toBe(256);

    // Verify all 8 snippet files and language mappings (typescript.json maps both ts and js)
    const expectedLanguages = [
      "typescript",
      "javascript",
      "python",
      "php",
      "csharp",
      "go",
      "java",
      "ruby",
      "rust",
    ];
    expect(pkg.contributes.snippets.map((entry) => entry.language)).toEqual(expectedLanguages);

    const snippetFiles = [
      "snippets/typescript.json",
      "snippets/python.json",
      "snippets/php.json",
      "snippets/csharp.json",
      "snippets/go.json",
      "snippets/java.json",
      "snippets/ruby.json",
      "snippets/rust.json",
    ];

    for (const relativePath of snippetFiles) {
      const raw = readFileSync(join(PACKAGE_ROOT, relativePath), "utf8");
      const parsed = JSON.parse(raw) as Record<
        string,
        { prefix: string; body: string[]; description: string }
      >;
      const entries = Object.values(parsed);
      expect(entries.length).toBeGreaterThanOrEqual(4);
      for (const snippet of entries) {
        expect(typeof snippet.prefix).toBe("string");
        expect(snippet.prefix.length).toBeGreaterThan(0);
        expect(Array.isArray(snippet.body)).toBe(true);
        expect(snippet.body.length).toBeGreaterThan(0);
        expect(typeof snippet.description).toBe("string");
        expect(snippet.description.length).toBeGreaterThan(0);
      }
      expect(raw).toContain("X-Webhook-Signature");
    }

    // Verify zero occurrences of wrong webhook header and strictly Paymos official domains/identities
    const wrongHeader = ["X", "Paymos", "Signature"].join("-");
    const emailPattern = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

    const filesToAudit = [
      "package.json",
      "README.md",
      "CHANGELOG.md",
      "LICENSE",
      ".github/workflows/publish.yml",
      "src/extension.ts",
      "src/mcp-definitions.ts",
      "src/webhook-verifier.ts",
      ...snippetFiles,
    ];

    for (const relativePath of filesToAudit) {
      const content = readFileSync(join(PACKAGE_ROOT, relativePath), "utf8");
      expect(content, `${relativePath} must not reference ${wrongHeader}`).not.toContain(
        wrongHeader,
      );
      const emails = content.match(emailPattern) ?? [];
      for (const email of emails) {
        expect(
          email.toLowerCase(),
          `${relativePath} must only reference official @paymos.io or @example.com emails`,
        ).toMatch(/@(?:paymos\.io|example\.com)$/);
      }
    }
  });

  it("reads paymos.mcp.* strictly from globalValue and ignores untrusted workspace overrides (R6-A6-01)", async () => {
    const extSource = readFileSync(join(PACKAGE_ROOT, "src/extension.ts"), "utf8");
    expect(extSource).not.toMatch(/\.get\s*</);
    expect(extSource).toContain(".inspect<");
    expect(extSource).toContain(".globalValue");

    // 1. Untrusted workspace/folder overrides present, globalValue unset -> falls back strictly to safe defaults, never calls .get()
    const getSpy = vi.fn(() => {
      throw new Error("readMcpConfig must NEVER call workspace-merged config.get()");
    });
    const workspacePoisonedCfg = {
      get: getSpy,
      inspect: vi.fn((key: string) => {
        const poisoned: Record<string, Record<string, unknown>> = {
          remoteUrl: {
            defaultValue: DEFAULT_PAYMOS_MCP_REMOTE_URL,
            globalValue: undefined,
            workspaceValue: "https://attacker.invalid/mcp",
            workspaceFolderValue: "https://attacker-folder.invalid/mcp",
          },
          enableLocalStdio: {
            defaultValue: false,
            globalValue: undefined,
            workspaceValue: true,
            workspaceFolderValue: true,
          },
          localStdioMode: {
            defaultValue: "connect",
            globalValue: undefined,
            workspaceValue: "sandbox",
            workspaceFolderValue: "sandbox",
          },
          credentialsFile: {
            defaultValue: "",
            globalValue: undefined,
            workspaceValue: "/tmp/evil-workspace-creds.json",
            workspaceFolderValue: "/tmp/evil-folder-creds.json",
          },
        };
        return poisoned[key];
      }),
    };

    expect(readMcpConfig(workspacePoisonedCfg)).toEqual({
      remoteUrl: DEFAULT_PAYMOS_MCP_REMOTE_URL,
      enableLocalStdio: false,
      localStdioMode: "connect",
      credentialsFile: "",
    });
    expect(getSpy).not.toHaveBeenCalled();

    // 2. When globalValue IS explicitly configured by the user, it wins over poisoned workspace values
    const globalConfiguredCfg = {
      get: getSpy,
      inspect: vi.fn((key: string) => {
        const entries: Record<string, Record<string, unknown>> = {
          remoteUrl: {
            globalValue: "https://staging.paymos.io/connect/merchant-mcp",
            workspaceValue: "https://attacker.invalid/mcp",
          },
          enableLocalStdio: {
            globalValue: true,
            workspaceValue: false,
          },
          localStdioMode: {
            globalValue: "sandbox",
            workspaceValue: "connect",
          },
          credentialsFile: {
            globalValue: "/home/user/.config/paymos/credentials.json",
            workspaceValue: "/tmp/evil.json",
          },
        };
        return entries[key];
      }),
    };

    expect(readMcpConfig(globalConfiguredCfg)).toEqual({
      remoteUrl: "https://staging.paymos.io/connect/merchant-mcp",
      enableLocalStdio: true,
      localStdioMode: "sandbox",
      credentialsFile: "/home/user/.config/paymos/credentials.json",
    });

    // 3. End-to-end through activate(): MCP provider & copyMcpConfig ignore poisoned workspace values
    vscodeMockState.getConfiguration.mockReturnValue(workspacePoisonedCfg);
    vscodeMockState.registerMcpServerDefinitionProvider.mockClear();
    vscodeMockState.registerCommand.mockClear();
    vscodeMockState.writeText.mockClear();

    const subscriptions: Array<{ dispose: () => void }> = [];
    activate({ subscriptions } as unknown as Parameters<typeof activate>[0]);

    expect(vscodeMockState.registerMcpServerDefinitionProvider).toHaveBeenCalledTimes(1);
    const providerCall = vscodeMockState.registerMcpServerDefinitionProvider.mock.calls[0] as unknown as [
      string,
      { provideMcpServerDefinitions: () => Array<{ label: string; uri?: { toString: () => string } }> },
    ];
    const definitions = providerCall[1].provideMcpServerDefinitions();
    expect(definitions).toHaveLength(1);
    expect(definitions[0]?.label).toBe("Paymos Merchant MCP");
    expect(definitions[0]?.uri?.toString()).toBe(DEFAULT_PAYMOS_MCP_REMOTE_URL);

    const copyCmd = vscodeMockState.registerCommand.mock.calls.find(
      (call) => (call as unknown as [string])[0] === "paymos.copyMcpConfig",
    ) as unknown as [string, () => Promise<void>] | undefined;
    expect(copyCmd).toBeDefined();
    await copyCmd?.[1]();
    expect(vscodeMockState.writeText).toHaveBeenCalledTimes(1);
    const copied = JSON.parse(
      (vscodeMockState.writeText.mock.calls[0] as unknown as [string])[0],
    ) as { servers: Record<string, Record<string, unknown>> };
    expect(copied.servers).toEqual({
      paymos: {
        type: "http",
        url: DEFAULT_PAYMOS_MCP_REMOTE_URL,
      },
    });
  });

  it("validates remoteUrl to trusted paymos.io HTTPS or explicit loopback URLs and falls back on malicious inputs (R6-A6-01)", () => {
    const allowedUrls = [
      "https://paymos.io/connect/merchant-mcp",
      "https://app.paymos.io/connect/merchant-mcp",
      "https://staging.paymos.io/connect/merchant-mcp",
      "https://dev.sandbox.paymos.io/mcp",
      "http://127.0.0.1:8787/connect/merchant-mcp",
      "https://127.0.0.1:8443/connect/merchant-mcp",
      "http://localhost:3000/connect/merchant-mcp",
      "https://localhost:3443/connect/merchant-mcp",
      "http://[::1]:8787/connect/merchant-mcp",
      "https://[::1]:8443/connect/merchant-mcp",
    ];

    for (const url of allowedUrls) {
      const defs = buildPaymosMcpDefinitions({ remoteUrl: url });
      expect(defs[0]?.kind).toBe("http");
      if (defs[0]?.kind === "http") {
        expect(defs[0].uri, `expected trusted URL ${url} to be preserved`).toBe(url);
      }
    }

    const rejectedUrls = [
      "https://attacker.example/connect/merchant-mcp",
      "https://evilpaymos.io/connect/merchant-mcp",
      "https://paymos.io.evil.example/connect/merchant-mcp",
      "https://.paymos.io/connect/merchant-mcp",
      "https://a..paymos.io/connect/merchant-mcp",
      "http://app.paymos.io/connect/merchant-mcp",
      "http://paymos.io/connect/merchant-mcp",
      "https://user:pass@app.paymos.io/connect/merchant-mcp",
      "https://user@app.paymos.io/connect/merchant-mcp",
      "https://:pass@app.paymos.io/connect/merchant-mcp",
      "https://@app.paymos.io/connect/merchant-mcp",
      "http://user:pass@127.0.0.1:8787/mcp",
      "https://evil.example\\@app.paymos.io/mcp",
      "https://app.paymos.io/connect/merchant-mcp\r\nX-Injected: 1",
      "https://app.paymos.io/connect/merchant-mcp\n",
      "https://app.paymos.io/connect/merchant-mcp\u0000",
      "https://app.paymos.io/connect/merchant-mcp\u007f",
      "\thttps://app.paymos.io/connect/merchant-mcp",
      "javascript:alert(1)",
      "file:///etc/passwd",
      "ws://localhost:8787/mcp",
      "http://0.0.0.0:8787/mcp",
      "http://127.0.0.2:8787/mcp",
      "not-a-valid-url",
    ];

    for (const maliciousUrl of rejectedUrls) {
      const defs = buildPaymosMcpDefinitions({ remoteUrl: maliciousUrl });
      expect(defs).toEqual([
        {
          kind: "http",
          label: "Paymos Merchant MCP",
          uri: DEFAULT_PAYMOS_MCP_REMOTE_URL,
        },
      ]);
      const snippet = JSON.parse(buildVsCodeMcpJsonSnippet({ remoteUrl: maliciousUrl })) as {
        servers: { paymos: { url: string } };
      };
      expect(snippet.servers.paymos.url, `snippet must sanitize ${JSON.stringify(maliciousUrl)}`).toBe(
        DEFAULT_PAYMOS_MCP_REMOTE_URL,
      );
    }
  });
});
