import Fastify from 'fastify';
import { createRequestId } from './github-signature.js';
import { createArgoCDForwarder } from './argocd-forwarder.js';
import { createWebhookFilterPipeline } from './webhook-filters.js';
import { createGitHubWebhookHandler } from './github-webhook-handler.js';

/**
 * Ensambla Fastify con dependencias concretas (composición raíz).
 */
export function buildApp({ config, logger }) {
  const argocdForwarder = createArgoCDForwarder({
    url: config.argocdWebhookUrl,
    retryCount: config.retryCount,
    retryDelayMs: config.retryDelayMs,
    tlsSkipVerify: config.argocdTlsSkipVerify,
  });

  const filterPipeline = createWebhookFilterPipeline({
    allowedEvents: config.allowedEvents,
    allowedRepos: config.allowedRepos,
    allowedBranches: config.allowedBranches,
    pathPrefix: config.pathPrefix,
  });

  const handleWebhook = createGitHubWebhookHandler({
    githubSecret: config.githubSecret,
    argocdForwarder,
    filterPipeline,
    pathPrefix: config.pathPrefix,
  });

  const app = Fastify({
    loggerInstance: logger,
    genReqId: createRequestId,
  });

  app.removeContentTypeParser('application/json');
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'buffer' },
    function (_req, body, done) {
      done(null, body);
    }
  );

  app.get('/health', async () => ({ ok: true }));

  for (const path of config.webhookPostPaths) {
    app.post(path, handleWebhook);
  }

  return app;
}
