import { Agent, fetch as undiciFetch } from 'undici';

const HEADERS_TO_PASS = [
  'x-github-event',
  'x-hub-signature-256',
  'x-github-delivery',
  'x-github-hook-id',
  'x-github-hook-installation-target-id',
];

/**
 * Reenvío HTTP hacia Argo CD. Depende solo de URL/TLS/reintentos (I segregada).
 */
export function createArgoCDForwarder(options) {
  const {
    url,
    retryCount,
    retryDelayMs,
    tlsSkipVerify,
  } = options;

  const dispatcher = tlsSkipVerify
    ? new Agent({ connect: { rejectUnauthorized: false } })
    : undefined;

  function buildForwardHeaders(rawBody, incomingHeaders) {
    const forwardHeaders = {
      'Content-Type': 'application/json',
      'Content-Length': String(Buffer.byteLength(rawBody)),
    };
    for (const h of HEADERS_TO_PASS) {
      const v = incomingHeaders[h];
      if (v) forwardHeaders[h] = v;
    }
    return forwardHeaders;
  }

  return {
    async forward(rawBody, incomingHeaders) {
      const forwardHeaders = buildForwardHeaders(rawBody, incomingHeaders);
      let lastErr;
      for (let attempt = 0; attempt <= retryCount; attempt++) {
        if (attempt > 0) {
          await new Promise((r) => setTimeout(r, retryDelayMs * attempt));
        }
        try {
          const res = await undiciFetch(url, {
            method: 'POST',
            headers: forwardHeaders,
            body: rawBody,
            dispatcher,
          });
          const text = await res.text();
          return { status: res.status, body: text };
        } catch (err) {
          lastErr = err;
        }
      }
      throw lastErr;
    },
  };
}
