import crypto from 'crypto';

/**
 * Verificación HMAC SHA-256 al estilo GitHub (X-Hub-Signature-256).
 * Sin dependencias de HTTP: fácil de testear.
 */
export function verifyGitHubSha256(secret, rawBody, signatureHeader) {
  const sig =
    typeof signatureHeader === 'string' ? signatureHeader.trim() : '';
  if (!secret || !sig || !sig.startsWith('sha256=')) {
    return false;
  }
  const theirs = sig.slice(7);
  const hmac = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(theirs, 'hex'), Buffer.from(hmac, 'hex'));
  } catch {
    return false;
  }
}

export function normalizeHubSignature256(headerValue) {
  if (typeof headerValue !== 'string') return '';
  return headerValue.trim();
}

export function createRequestId() {
  return crypto.randomUUID();
}
