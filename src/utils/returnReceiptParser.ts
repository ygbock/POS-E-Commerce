export type ParsedReceiptSourceType =
  | 'qr-url'
  | 'tax-verify'
  | 'qr-json'
  | 'barcode'
  | 'manual';

export interface ParsedReceiptPayload {
  orderLookup: string;
  sourceType: ParsedReceiptSourceType;
  verifyCode?: string;
  raw: string;
}

function sanitizeLookupToken(token: string): string {
  return token
    .trim()
    .replace(/^#+/, '')
    .replace(/[\r\n\t\0]/g, '')
    .slice(0, 128);
}

/**
 * Safely extracts an order number or order ID from any AbaCha receipt QR code,
 * 1D barcode, fiscal verification string, or manual cashier input without ever
 * executing or navigating to scanned URLs.
 */
export function parseReturnReceiptCode(
  rawInput: string,
  mode: 'scanner' | 'manual' = 'scanner'
): ParsedReceiptPayload | null {
  if (!rawInput || typeof rawInput !== 'string') {
    return null;
  }

  const trimmed = rawInput.trim().slice(0, 1024);
  if (!trimmed) {
    return null;
  }

  // 1. Fiscal Tax Verification string:
  //    TAX-VERIFY|ORD-1001|AMT:125.00|TAX:10.00|HASH:ABCD1234|DATE:...
  if (trimmed.toUpperCase().startsWith('TAX-VERIFY|')) {
    const parts = trimmed.split('|');
    const orderToken = sanitizeLookupToken(parts[1] || '');
    if (!orderToken) return null;
    const hashPart = parts.find((p) => p.toUpperCase().startsWith('HASH:'));
    const verifyCode = hashPart ? sanitizeLookupToken(hashPart.slice(5)) : undefined;
    return {
      orderLookup: orderToken,
      sourceType: 'tax-verify',
      verifyCode: verifyCode || undefined,
      raw: trimmed,
    };
  }

  // 2. JSON-encoded receipt payload
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const candidate =
        (typeof parsed.orderNumber === 'string' && parsed.orderNumber) ||
        (typeof parsed.order_number === 'string' && parsed.order_number) ||
        (typeof parsed.order === 'string' && parsed.order) ||
        (typeof parsed.orderId === 'string' && parsed.orderId) ||
        (typeof parsed.id === 'string' && parsed.id) ||
        '';
      const cleaned = sanitizeLookupToken(candidate);
      if (cleaned) {
        const verify =
          typeof parsed.verify === 'string'
            ? sanitizeLookupToken(parsed.verify)
            : typeof parsed.token === 'string'
              ? sanitizeLookupToken(parsed.token)
              : undefined;
        return {
          orderLookup: cleaned,
          sourceType: 'qr-json',
          verifyCode: verify || undefined,
          raw: trimmed,
        };
      }
    } catch {
      // Fall through to URL / barcode parsing
    }
  }

  // 3. Receipt / Returns / Survey URL payloads
  //    e.g. https://host/returns?order=ORD-1001&verify=ABCD1234
  //         https://host/receipt/ORD-1001?token=ABCD1234
  //         /receipt/ORD-1001
  if (/^(https?:\/\/|\/)/i.test(trimmed) || trimmed.includes('order=') || trimmed.includes('/receipt/')) {
    try {
      const urlObj = new URL(trimmed, 'https://abacha.local');
      if (urlObj.protocol === 'http:' || urlObj.protocol === 'https:') {
        const queryOrder =
          urlObj.searchParams.get('order') ||
          urlObj.searchParams.get('orderNumber') ||
          urlObj.searchParams.get('receipt') ||
          urlObj.searchParams.get('id');
        const verifyCode =
          urlObj.searchParams.get('verify') ||
          urlObj.searchParams.get('token') ||
          undefined;

        if (queryOrder) {
          const cleaned = sanitizeLookupToken(queryOrder);
          if (cleaned) {
            return {
              orderLookup: cleaned,
              sourceType: 'qr-url',
              verifyCode: verifyCode ? sanitizeLookupToken(verifyCode) : undefined,
              raw: trimmed,
            };
          }
        }

        const pathMatch = urlObj.pathname.match(/\/(?:receipt|receipts|orders|returns)\/([^/?#]+)/i);
        if (pathMatch?.[1]) {
          const cleaned = sanitizeLookupToken(decodeURIComponent(pathMatch[1]));
          if (cleaned) {
            return {
              orderLookup: cleaned,
              sourceType: 'qr-url',
              verifyCode: verifyCode ? sanitizeLookupToken(verifyCode) : undefined,
              raw: trimmed,
            };
          }
        }
      }
    } catch {
      // Fall through to plain token
    }
  }

  // 4. Plain barcode, order number (#ORD-1001), or internal order UUID/id
  const plainToken = sanitizeLookupToken(trimmed);
  if (!plainToken) return null;

  return {
    orderLookup: plainToken,
    sourceType: mode === 'manual' ? 'manual' : 'barcode',
    raw: trimmed,
  };
}
