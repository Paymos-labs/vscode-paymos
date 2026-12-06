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

/**
 * Builds the ordered list of Paymos MCP server descriptors for VS Code's native
 * `mcpServerDefinitionProviders` API.
 *
 * - Always registers the remote OAuth 2.1 Streamable HTTP server (`Paymos Merchant MCP`).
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
  const trimmedUrl = typeof config.remoteUrl === "string" ? config.remoteUrl.trim() : "";
  const remoteUrl = trimmedUrl.length > 0 ? trimmedUrl : DEFAULT_PAYMOS_MCP_REMOTE_URL;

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
