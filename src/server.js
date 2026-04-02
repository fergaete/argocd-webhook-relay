import { loadConfig } from './config.js';
import { createRootLogger } from './logger.js';
import { buildApp } from './build-app.js';

async function main() {
  const config = loadConfig();
  const logger = createRootLogger(config);
  const app = buildApp({ config, logger });

  await app.listen({ port: config.port, host: '0.0.0.0' });

  app.log.info(
    {
      port: config.port,
      argocdUrl: config.argocdWebhookUrl,
      tlsSkipVerify: config.argocdTlsSkipVerify,
      filters: {
        branches: config.allowedBranches.length ? config.allowedBranches : 'any',
        repos: config.allowedRepos.length ? config.allowedRepos : 'any',
        events: config.allowedEvents.length ? config.allowedEvents : 'any',
        pathPrefix: config.pathPrefix || 'any',
      },
    },
    'webhook relay listening'
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
