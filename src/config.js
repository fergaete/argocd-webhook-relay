/**
 * Configuración centralizada (lectura de env). Un solo lugar para valores por defecto y tipos.
 */
export function parseList(value) {
  if (!value || typeof value !== 'string') return [];
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function loadConfig(env = process.env) {
  const githubSecret = (env.GITHUB_SECRET ?? '').trim();
  const argocdWebhookUrl =
    env.ARGOCD_WEBHOOK_URL ??
    'https://argocd-server.argocd.svc.cluster.local/api/webhook';

  return Object.freeze({
    port: Number(env.PORT ?? 3000),
    logLevel: env.LOG_LEVEL ?? 'info',
    githubSecret,
    argocdWebhookUrl,
    allowedBranches: parseList(env.ALLOWED_BRANCHES),
    allowedRepos: parseList(env.ALLOWED_REPOS),
    allowedEvents: parseList(env.ALLOWED_EVENTS),
    pathPrefix: (env.PATH_PREFIX ?? '').trim(),
    retryCount: Math.max(0, Number(env.RETRY_COUNT ?? 2)),
    retryDelayMs: Math.max(0, Number(env.RETRY_DELAY_MS ?? 500)),
    argocdTlsSkipVerify: env.ARGOCD_TLS_SKIP_VERIFY === 'true',
    webhookPostPaths: Object.freeze([
      '/webhook/github',
      '/webhook/argocd-push',
      '/hooks/argocd-push',
    ]),
  });
}
