import {
  normalizeHubSignature256,
  verifyGitHubSha256,
} from './github-signature.js';

/**
 * Orquesta validación → filtros → forward. Depende de abstracciones inyectadas (D).
 *
 * @param {object} deps
 * @param {string} deps.githubSecret
 * @param {{ forward: (body: Buffer, headers: object) => Promise<{status:number, body:string}> }} deps.argocdForwarder
 * @param {{ evaluate: (event: string, payload: object) => { pass: boolean, reason?: string }, branchForEvent: Function }} deps.filterPipeline
 * @param {string} [deps.pathPrefix] solo para logs de filtro path_prefix
 */
export function createGitHubWebhookHandler(deps) {
  const { githubSecret, argocdForwarder, filterPipeline, pathPrefix } = deps;

  return async function handleGitHubWebhook(request, reply) {
    const reqId = request.id;
    const log = request.log;
    const rawBody = request.body;

    if (!Buffer.isBuffer(rawBody) || rawBody.length === 0) {
      return reply.code(400).send({ error: 'empty_or_invalid_body' });
    }

    if (!githubSecret) {
      log.error({ reqId }, 'GITHUB_SECRET is not set');
      return reply.code(500).send({ error: 'server_misconfigured' });
    }

    const sigStr = normalizeHubSignature256(
      request.headers['x-hub-signature-256']
    );
    if (!sigStr) {
      log.warn(
        { reqId },
        'missing_x_hub_signature_256 (¿proxy/Smee sin pass-through de headers?)'
      );
      return reply.code(401).send({ error: 'missing_signature_header' });
    }

    if (!verifyGitHubSha256(githubSecret, rawBody, sigStr)) {
      log.warn(
        { reqId },
        'hmac_mismatch (GITHUB_SECRET debe coincidir con GitHub y Argo CD)'
      );
      return reply.code(401).send({ error: 'invalid_signature' });
    }

    const event = request.headers['x-github-event'];
    if (!event) {
      return reply.code(400).send({ error: 'missing_x_github_event' });
    }

    if (event === 'ping') {
      log.info({ reqId }, 'github_ping_ack');
      return reply.code(200).send({ ok: true, ping: true });
    }

    let payload;
    try {
      payload = JSON.parse(rawBody.toString('utf8'));
    } catch {
      return reply.code(400).send({ error: 'invalid_json' });
    }

    const filterResult = filterPipeline.evaluate(event, payload);
    if (!filterResult.pass) {
      const { reason } = filterResult;
      const ctx =
        reason === 'repo'
          ? { repo: payload.repository?.full_name }
          : reason === 'branch'
            ? { event, branch: filterPipeline.branchForEvent(event, payload) }
            : reason === 'path_prefix'
              ? { pathPrefix }
              : { event };
      log.info({ reqId, ...ctx }, `filtered_by_${reason}`);
      return reply
        .code(202)
        .send({ ok: true, filtered: true, reason });
    }

    try {
      const { status, body } = await argocdForwarder.forward(
        rawBody,
        request.headers
      );
      log.info({ reqId, argocdStatus: status }, 'forwarded_to_argocd');
      return reply.code(status >= 200 && status < 300 ? 200 : 502).send({
        ok: status >= 200 && status < 300,
        argocdStatus: status,
        argocdBody: body.length > 2000 ? `${body.slice(0, 2000)}…` : body,
      });
    } catch (err) {
      log.error({ reqId, err }, 'forward_failed');
      return reply.code(502).send({
        error: 'argocd_unreachable',
        message: String(err.message),
      });
    }
  };
}
