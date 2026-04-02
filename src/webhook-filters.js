/**
 * Reglas de filtrado del payload ya parseado. Cada función: una condición (S de SOLID).
 * El pipeline las aplica en orden; añadir regla = extender sin modificar las existentes (O).
 */

function branchForEvent(event, payload) {
  if (event === 'push' && payload.ref) {
    return payload.ref.replace(/^refs\/heads\//, '') || null;
  }
  if (event === 'pull_request' && payload.pull_request?.base?.ref) {
    return payload.pull_request.base.ref;
  }
  return null;
}

function collectTouchedPaths(payload) {
  const paths = new Set();
  const commits = payload.commits;
  if (Array.isArray(commits)) {
    for (const c of commits) {
      for (const k of ['added', 'modified', 'removed']) {
        const arr = c[k];
        if (Array.isArray(arr)) {
          for (const p of arr) paths.add(p);
        }
      }
    }
  }
  if (paths.size === 0 && payload.head_commit) {
    const head = payload.head_commit;
    for (const k of ['modified', 'added', 'removed']) {
      const arr = head[k];
      if (Array.isArray(arr)) {
        for (const p of arr) paths.add(p);
      }
    }
  }
  return paths;
}

function ruleEvent(allowed) {
  return (event, _payload) => {
    if (allowed.length === 0) return { pass: true };
    return allowed.includes(event)
      ? { pass: true }
      : { pass: false, reason: 'event' };
  };
}

function ruleRepo(allowed) {
  return (_event, payload) => {
    if (allowed.length === 0) return { pass: true };
    const full = payload.repository?.full_name;
    return full && allowed.includes(full)
      ? { pass: true }
      : { pass: false, reason: 'repo' };
  };
}

function ruleBranch(allowed) {
  return (event, payload) => {
    if (allowed.length === 0) return { pass: true };
    const branch = branchForEvent(event, payload);
    if (!branch) return { pass: false, reason: 'branch' };
    return allowed.includes(branch)
      ? { pass: true }
      : { pass: false, reason: 'branch' };
  };
}

function rulePathPrefix(prefix) {
  return (event, payload) => {
    if (!prefix || event !== 'push') return { pass: true };
    const paths = collectTouchedPaths(payload);
    const norm = prefix.endsWith('/') ? prefix : `${prefix}/`;
    for (const p of paths) {
      if (p === prefix || p.startsWith(norm)) return { pass: true };
    }
    return { pass: false, reason: 'path_prefix' };
  };
}

/** @param {{ allowedEvents: string[], allowedRepos: string[], allowedBranches: string[], pathPrefix: string }} filterConfig */
export function createWebhookFilterPipeline(filterConfig) {
  const rules = [
    ruleEvent(filterConfig.allowedEvents),
    ruleRepo(filterConfig.allowedRepos),
    ruleBranch(filterConfig.allowedBranches),
    rulePathPrefix(filterConfig.pathPrefix),
  ];

  return {
    evaluate(event, payload) {
      for (const rule of rules) {
        const out = rule(event, payload);
        if (!out.pass) return out;
      }
      return { pass: true };
    },
    /** expuesto para logs */
    branchForEvent,
  };
}
