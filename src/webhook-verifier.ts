import { createHmac, timingSafeEqual } from "node:crypto";

export const PAYMOS_WEBHOOK_SIGNATURE_HEADER = "X-Webhook-Signature";
export const DEFAULT_WEBHOOK_TOLERANCE_SECONDS = 300;

export type WebhookVerificationFailureReason =
  | "empty_secret"
  | "malformed_header"
  | "timestamp_skew"
  | "signature_mismatch";

export interface WebhookVerificationInput {
  readonly secret: string;
  readonly signatureHeader: string;
  readonly rawBody: string | Buffer;
  readonly nowSeconds?: number;
  readonly toleranceSeconds?: number;
}

export type WebhookVerificationResult =
  | { readonly valid: true; readonly timestamp: number }
  | {
      readonly valid: false;
      readonly reason: WebhookVerificationFailureReason;
      readonly message: string;
      readonly timestamp?: number;
    };

interface ParsedSignatureHeader {
  readonly timestamp: number;
  readonly signatures: readonly string[];
}

function parseSignatureHeader(header: string): ParsedSignatureHeader | null {
  if (typeof header !== "string" || header.trim() === "") {
    return null;
  }

  let timestamp: number | undefined;
  let timestampCount = 0;
  const signatures: string[] = [];

  for (const part of header.split(",")) {
    const separator = part.indexOf("=");
    if (separator < 1) {
      continue;
    }

    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();

    if (key === "t") {
      timestampCount += 1;
      if (!/^\d+$/.test(value)) {
        return null;
      }
      timestamp = Number(value);
    } else if (key === "v1" && value !== "") {
      signatures.push(value);
    }
  }

  if (
    timestamp === undefined ||
    timestampCount !== 1 ||
    !Number.isSafeInteger(timestamp) ||
    signatures.length === 0
  ) {
    return null;
  }

  return { timestamp, signatures };
}

/**
 * Verifies a Paymos `X-Webhook-Signature` header locally with `node:crypto`.
 *
 * Parity with `plugins/typescript-sdk/src/webhooks.ts`:
 * - Canonical header format: `t=<unix-seconds>,v1=<64-hex>[,v1=<64-hex>]`.
 * - Rejects empty secrets, missing or duplicate `t=` fields, missing `v1=` fields,
 *   timestamps outside `toleranceSeconds`, and non-matching signatures.
 * - Accepts if ANY valid 64-char hex `v1=` matches `HMAC-SHA256(secret, "${t}.${rawBody}")`
 *   using constant-time comparison (`timingSafeEqual`) to support dual-`v1=` secret rotation.
 * - Never echoes `secret` in any error message or return value.
 */
export function verifyPaymosWebhookSignature(
  input: WebhookVerificationInput,
): WebhookVerificationResult {
  if (typeof input.secret !== "string" || input.secret.trim() === "") {
    return {
      valid: false,
      reason: "empty_secret",
      message: "Webhook signing secret must be a non-empty string.",
    };
  }

  const parsed = parseSignatureHeader(input.signatureHeader);
  if (!parsed) {
    return {
      valid: false,
      reason: "malformed_header",
      message: `Header ${PAYMOS_WEBHOOK_SIGNATURE_HEADER} must contain one t=<unix> timestamp and at least one v1=<64-hex> signature.`,
    };
  }

  const nowSeconds =
    input.nowSeconds !== undefined
      ? input.nowSeconds
      : Math.floor(Date.now() / 1000);
  const toleranceSeconds =
    input.toleranceSeconds !== undefined
      ? input.toleranceSeconds
      : DEFAULT_WEBHOOK_TOLERANCE_SECONDS;

  if (
    !Number.isFinite(nowSeconds) ||
    !Number.isSafeInteger(toleranceSeconds) ||
    toleranceSeconds < 0 ||
    Math.abs(nowSeconds - parsed.timestamp) > toleranceSeconds
  ) {
    return {
      valid: false,
      reason: "timestamp_skew",
      timestamp: parsed.timestamp,
      message: `Webhook timestamp ${parsed.timestamp} is outside the allowed tolerance window.`,
    };
  }

  const expected = createHmac("sha256", input.secret)
    .update(`${parsed.timestamp}.`)
    .update(input.rawBody)
    .digest();

  const matched = parsed.signatures.some((signature) => {
    if (!/^[0-9a-fA-F]{64}$/.test(signature)) {
      return false;
    }
    const candidate = Buffer.from(signature, "hex");
    return candidate.length === expected.length && timingSafeEqual(candidate, expected);
  });

  if (!matched) {
    return {
      valid: false,
      reason: "signature_mismatch",
      timestamp: parsed.timestamp,
      message: `None of the v1 signatures in ${PAYMOS_WEBHOOK_SIGNATURE_HEADER} matched the payload.`,
    };
  }

  return {
    valid: true,
    timestamp: parsed.timestamp,
  };
}
