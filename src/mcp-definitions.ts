export const DEFAULT_PAYMOS_MCP_REMOTE_URL = "https://app.paymos.io/connect/merchant-mcp";

export type PaymosLocalStdioMode = "connect" | "sandbox";

export interface PaymosMcpConfig {
  readonly remoteUrl?: string;
  readonly enableLocalStdio?: boolean;
  readonly localStdioMode?: PaymosLocalStdioMode;
  readonly credentialsFile?: string;
}

export interface PaymosMcpHttpDescriptor {
  readonly kind: "http";
  readonly label: string;
  readonly uri: string;
}

export interface PaymosMcpStdioDescriptor {
  readonly kind: "stdio";
  readonly label: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
}

export type PaymosMcpDescriptor = PaymosMcpHttpDescriptor | PaymosMcpStdioDescriptor;

const CONTROL_CHAR_PATTERN = /[\x00-\x1f\x7f]/;

function resolveTrustedRemoteUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== "string" || CONTROL_CHAR_PATTERN.test(rawUrl)) {
    return DEFAULT_PAYMOS_MCP_REMOTE_URL;
  }

  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return DEFAULT_PAYMOS_MCP_REMOTE_URL;
  }

  const schemeSeparator = trimmed.indexOf("://");
  if (schemeSeparator === -1) {
    return DEFAULT_PAYMOS_MCP_REMOTE_URL;
  }

  const afterScheme = trimmed.slice(schemeSeparator + 3);
  const authorityEnd = afterScheme.search(/[/?#]/);
  const rawAuthority = authorityEnd === -1 ? afterScheme : afterScheme.slice(0, authorityEnd);
  if (rawAuthority.includes("@") || rawAuthority.includes("\\")) {
    return DEFAULT_PAYMOS_MCP_REMOTE_URL;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return DEFAULT_PAYMOS_MCP_REMOTE_URL;
  }

  if (parsed.username !== "" || parsed.password !== "") {
    return DEFAULT_PAYMOS_MCP_REMOTE_URL;
  }

  const hostname = parsed.hostname.toLowerCase();
  const isPaymosHost =
    hostname === "paymos.io" ||
    (hostname.endsWith(".paymos.io") &&
      hostname.length > ".paymos.io".length &&
      !hostname.startsWith(".") &&
      !hostname.includes(".."));
  const isLoopbackHost =
    hostname === "127.0.0.1" ||
    hostname === "localhost" ||
    hostname === "[::1]";

  if (parsed.protocol === "https:" && (isPaymosHost || isLoopbackHost)) {
    return parsed.toString();
  }

  if (parsed.protocol === "http:" && isLoopbackHost) {
    return parsed.toString();
  }

  return DEFAULT_PAYMOS_MCP_REMOTE_URL;
}

/**
 * Builds the ordered list of Paymos MCP server descriptors for VS Code's native
 * `mcpServerDefinitionProviders` API.
 *
 * - Always registers the remote OAuth 2.1 Streamable HTTP server (`Paymos Merchant MCP`),
 *   validating `remoteUrl` to trusted `https://[*.]paymos.io` or explicit loopback dev URLs
 *   with no userinfo or control characters (falling back to `DEFAULT_PAYMOS_MCP_REMOTE_URL`).
 * - When `enableLocalStdio` is true:
 *   - `connect` mode (default): zero-secret `@paymos/mcp connect` stdio bridge.
 *   - `sandbox` mode: `@paymos/mcp` with `PAYMOS_CREDENTIALS_FILE` ONLY when
 *     `credentialsFile` is non-empty (prevents spawning a broken process without credentials).
 * - On Windows (`win32`), wraps `npx` via `cmd /d /c npx` matching `plugins/mcp/src/setup.ts`.
 */
export function buildPaymosMcpDefinitions(
  config: PaymosMcpConfig = {},
  platform: NodeJS.Platform = process.platform,
): PaymosMcpDescriptor[] {
  const remoteUrl = resolveTrustedRemoteUrl(config.remoteUrl);

  const descriptors: PaymosMcpDescriptor[] = [
    {
      kind: "http",
      label: "Paymos Merchant MCP",
      uri: remoteUrl,
    },
  ];

  if (!config.enableLocalStdio) {
    return descriptors;
  }

  const mode: PaymosLocalStdioMode = config.localStdioMode === "sandbox" ? "sandbox" : "connect";
  const isWindows = platform === "win32";

  if (mode === "connect") {
    descriptors.push({
      kind: "stdio",
      label: "Paymos Local MCP Bridge",
      command: isWindows ? "cmd" : "npx",
      args: isWindows
        ? ["/d", "/c", "npx", "-y", "@paymos/mcp", "connect"]
        : ["-y", "@paymos/mcp", "connect"],
    });
    return descriptors;
  }

  const credentialsPath = typeof config.credentialsFile === "string" ? config.credentialsFile.trim() : "";
  if (credentialsPath.length === 0) {
    return descriptors;
  }

  descriptors.push({
    kind: "stdio",
    label: "Paymos Local Sandbox MCP",
    command: isWindows ? "cmd" : "npx",
    args: isWindows
      ? ["/d", "/c", "npx", "-y", "@paymos/mcp"]
      : ["-y", "@paymos/mcp"],
    env: {
      PAYMOS_CREDENTIALS_FILE: credentialsPath,
    },
  });

  return descriptors;
}

/**
 * Formats a `.vscode/mcp.json` configuration snippet matching the active Paymos MCP settings.
 */
export function buildVsCodeMcpJsonSnippet(
  config: PaymosMcpConfig = {},
  platform: NodeJS.Platform = process.platform,
): string {
  const descriptors = buildPaymosMcpDefinitions(config, platform);
  const servers: Record<string, Record<string, unknown>> = {};

  for (const descriptor of descriptors) {
    if (descriptor.kind === "http") {
      servers["paymos"] = {
        type: "http",
        url: descriptor.uri,
      };
    } else {
      const entry: Record<string, unknown> = {
        type: "stdio",
        command: descriptor.command,
        args: [...descriptor.args],
      };
      if (descriptor.env) {
        entry["env"] = { ...descriptor.env };
      }
      servers["paymos-local"] = entry;
    }
  }

  return `${JSON.stringify({ servers }, null, 2)}\n`;
}
