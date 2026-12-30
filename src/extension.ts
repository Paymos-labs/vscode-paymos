import * as vscode from "vscode";
import {
  buildPaymosMcpDefinitions,
  buildVsCodeMcpJsonSnippet,
  DEFAULT_PAYMOS_MCP_REMOTE_URL,
  type PaymosMcpConfig,
  type PaymosMcpDescriptor,
} from "./mcp-definitions";
import {
  PAYMOS_WEBHOOK_SIGNATURE_HEADER,
  verifyPaymosWebhookSignature,
} from "./webhook-verifier";

const MCP_PROVIDER_ID = "paymos.mcp";
const DOCS_URL = "https://paymos.io/docs";
const SANDBOX_URL = "https://app.paymos.io";

export interface PaymosMcpConfigInspector {
  inspect<T>(section: string): { readonly globalValue?: T } | undefined;
}

export function readMcpConfig(
  cfg: PaymosMcpConfigInspector = vscode.workspace.getConfiguration("paymos.mcp"),
): PaymosMcpConfig {
  const rawRemoteUrl = cfg.inspect<string>("remoteUrl")?.globalValue;
  const remoteUrl =
    typeof rawRemoteUrl === "string" ? rawRemoteUrl : DEFAULT_PAYMOS_MCP_REMOTE_URL;

  const rawEnableLocalStdio = cfg.inspect<boolean>("enableLocalStdio")?.globalValue;
  const enableLocalStdio =
    typeof rawEnableLocalStdio === "boolean" ? rawEnableLocalStdio : false;

  const rawMode = cfg.inspect<string>("localStdioMode")?.globalValue;
  const localStdioMode = rawMode === "sandbox" ? "sandbox" : "connect";

  const rawCredentialsFile = cfg.inspect<string>("credentialsFile")?.globalValue;
  const credentialsFile =
    typeof rawCredentialsFile === "string" ? rawCredentialsFile : "";

  return {
    remoteUrl,
    enableLocalStdio,
    localStdioMode,
    credentialsFile,
  };
}

function toVsCodeMcpDefinition(descriptor: PaymosMcpDescriptor): vscode.McpServerDefinition {
  if (descriptor.kind === "http") {
    return new vscode.McpHttpServerDefinition(
      descriptor.label,
      vscode.Uri.parse(descriptor.uri),
    );
  }

  const args = [...descriptor.args];
  if (descriptor.env) {
    return new vscode.McpStdioServerDefinition(
      descriptor.label,
      descriptor.command,
      args,
      { ...descriptor.env },
    );
  }

  return new vscode.McpStdioServerDefinition(
    descriptor.label,
    descriptor.command,
    args,
  );
}

async function promptForRawBody(): Promise<string | undefined> {
  const editor = vscode.window.activeTextEditor;

  if (editor) {
    const hasSelection = !editor.selection.isEmpty;
    const options: Array<{ readonly label: string; readonly source: "selection" | "document" | "manual" }> = [];
    if (hasSelection) {
      options.push({
        label: "Use selected text in active editor (preserves exact bytes)",
        source: "selection",
      });
    }
    options.push({
      label: "Use entire active editor document (preserves exact bytes)",
      source: "document",
    });
    options.push({
      label: "Paste raw JSON body manually",
      source: "manual",
    });

    const picked = await vscode.window.showQuickPick(options, {
      placeHolder: "Choose the exact raw webhook request body to verify",
      ignoreFocusOut: true,
    });
    if (!picked) {
      return undefined;
    }
    if (picked.source === "selection") {
      return editor.document.getText(editor.selection);
    }
    if (picked.source === "document") {
      return editor.document.getText();
    }
  }

  return vscode.window.showInputBox({
    title: "Paymos: Verify Webhook Signature",
    prompt: "Paste the exact raw HTTP request body bytes before JSON parsing",
    placeHolder: '{"event_id":"evt_...","event_type":"invoice.paid",...}',
    ignoreFocusOut: true,
  });
}

async function runVerifyWebhookSignatureCommand(): Promise<void> {
  const secret = await vscode.window.showInputBox({
    title: "Paymos: Verify Webhook Signature (Offline)",
    prompt: "Enter your Paymos webhook signing secret (whsec_...). Verified locally; never saved or logged.",
    placeHolder: "whsec_...",
    password: true,
    ignoreFocusOut: true,
  });
  if (secret === undefined) {
    return;
  }

  const signatureHeader = await vscode.window.showInputBox({
    title: "Paymos: Verify Webhook Signature (Offline)",
    prompt: `Paste the ${PAYMOS_WEBHOOK_SIGNATURE_HEADER} header value`,
    placeHolder: "t=1709000000,v1=<64-char-hex>",
    ignoreFocusOut: true,
  });
  if (signatureHeader === undefined) {
    return;
  }

  const rawBody = await promptForRawBody();
  if (rawBody === undefined) {
    return;
  }

  const result = verifyPaymosWebhookSignature({
    secret,
    signatureHeader,
    rawBody,
  });

  if (result.valid) {
    void vscode.window.showInformationMessage(
      `Paymos ${PAYMOS_WEBHOOK_SIGNATURE_HEADER} is valid (timestamp: ${result.timestamp}).`,
    );
    return;
  }

  void vscode.window.showErrorMessage(
    `Paymos webhook verification failed (${result.reason}): ${result.message}`,
  );
}

export function activate(context: vscode.ExtensionContext): void {
  const didChangeDefinitions = new vscode.EventEmitter<void>();
  context.subscriptions.push(didChangeDefinitions);

  if (typeof vscode.lm?.registerMcpServerDefinitionProvider === "function") {
    const provider: vscode.McpServerDefinitionProvider = {
      onDidChangeMcpServerDefinitions: didChangeDefinitions.event,
      provideMcpServerDefinitions: () => {
        const descriptors = buildPaymosMcpDefinitions(readMcpConfig());
        return descriptors.map(toVsCodeMcpDefinition);
      },
    };

    context.subscriptions.push(
      vscode.lm.registerMcpServerDefinitionProvider(MCP_PROVIDER_ID, provider),
    );
  }

  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("paymos.mcp")) {
        didChangeDefinitions.fire();
      }
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(
      "paymos.verifyWebhookSignature",
      runVerifyWebhookSignatureCommand,
    ),
    vscode.commands.registerCommand("paymos.openDocs", async () => {
      await vscode.env.openExternal(vscode.Uri.parse(DOCS_URL));
    }),
    vscode.commands.registerCommand("paymos.openSandbox", async () => {
      await vscode.env.openExternal(vscode.Uri.parse(SANDBOX_URL));
    }),
    vscode.commands.registerCommand("paymos.copyMcpConfig", async () => {
      const snippet = buildVsCodeMcpJsonSnippet(readMcpConfig());
      await vscode.env.clipboard.writeText(snippet);
      void vscode.window.showInformationMessage(
        "Copied Paymos MCP configuration for .vscode/mcp.json to clipboard.",
      );
    }),
  );
}

export function deactivate(): void {
  // All disposables are registered on context.subscriptions.
}
