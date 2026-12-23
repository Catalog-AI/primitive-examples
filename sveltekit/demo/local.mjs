import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { choosePolicy } from '../../worker-pilot/reorder/policy.mjs';

// This loopback test double stays alive while the application restarts.
export async function demo(observe = () => {}) {
  const root = mkdtempSync(join(tmpdir(), 'reorder-'));
  const token = randomUUID();
  const runs = new Map();
  const service = createServer(async (req, res) => {
    function json(status, value) {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(value));
    }
    if (req.headers.authorization !== 'Bearer ' + token) return json(401, {});
    if (req.method === 'POST' && req.url === '/v1/jobs/reorder/runs') {
      const key = req.headers['idempotency-key'];
      let body = '';
      try {
        for await (const chunk of req) body += chunk;
      } catch {
        return res.destroy();
      }
      if (!key) return json(400, {});
      observe({ key, body });
      const prior = runs.get(key);
      if (prior) return prior.body === body ? json(202, prior.run) : json(409, {});
      const id = 'run_' + randomUUID().replaceAll('-', '');
      const run = { id, job: 'reorder', versionId: 'ver_local', status: 'queued' };
      runs.set(key, { body, run });
      res.destroy(); // Lose the receipt after accepting the work.
      setImmediate(() => {
        try {
          run.output = choosePolicy(JSON.parse(body).input, true);
          run.status = 'succeeded';
        } catch {
          run.status = 'failed';
        }
      });
      return;
    }
    const found = [...runs.values()].find(({ run }) => req.url === '/v1/runs/' + run.id);
    if (req.method !== 'GET' || !found) return json(404, {});
    observe({ read: found.run.id });
    json(200, found.run);
  });
  service.listen(0, '127.0.0.1');
  await once(service, 'listening');

  let app, port = 0;
  async function stop() {
    if (app && app.exitCode === null && app.signalCode === null) {
      const exited = once(app, 'exit');
      app.kill();
      await exited;
    }
  }
  return {
    runs,
    async restart() {
      await stop();
      app = fork(new URL('./app.mjs', import.meta.url), {
        env: {
          APP_PORT: String(port), DEMO_DB: join(root, 'plans.sqlite'),
          DEMO_PORT: String(service.address().port), DEMO_TOKEN: token
        }
      });
      port = await Promise.race([
        once(app, 'message').then(([value]) => value),
        once(app, 'exit').then(() => { throw Error('App exited during startup. Run npm run build first.'); })
      ]);
      return 'http://127.0.0.1:' + port;
    },
    async close() {
      await stop();
      service.close();
      service.closeAllConnections();
      rmSync(root, { recursive: true, force: true });
    }
  };
}

if (import.meta.main) {
  const local = await demo();
  try {
    console.log('Open', await local.restart());
    console.log('Press Enter to restart only SvelteKit. Press Ctrl+C to finish.');
    const lines = createInterface({ input: process.stdin });
    process.once('SIGINT', () => lines.close());
    for await (const _ of lines) console.log('Restarted', await local.restart());
  } finally {
    await local.close();
  }
}
