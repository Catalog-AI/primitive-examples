import type { Express, Request, Response } from 'express';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

type Plan = { owner: string; revision: string; stock: number };
type Authorize = (req: Request, revision: string, action: 'save' | 'check') => Promise<Plan | null>;
type Client = typeof import('../forecast-worker/first-job/client.mjs');
const key = (s: unknown): s is string => typeof s === 'string' && /^[a-zA-Z0-9]{1,24}$/.test(s);

// Register in src/server.ts before the Angular fallback. No queue access at startup.
export function mountForecast(app: Express, authorize: Authorize) {
  async function handle(req: Request, res: Response) {
    res.set('Cache-Control', 'private, no-store');
    const save = req.method === 'POST';
    const revision = req.params['revision'];
    if (!key(revision)) return res.sendStatus(404);

    const unknown = () => res.status(503).json({ status: 'unknown' });
    try {
      const plan = await authorize(req, revision, save ? 'save' : 'check');
      if (!plan || plan.revision !== revision || !key(plan.owner)) return res.sendStatus(404);
      if (!Number.isInteger(plan.stock) || plan.stock < 0 || plan.stock > 10000) {
        return res.sendStatus(422);
      }

      const id = `forecast-${plan.owner}-${revision}`;
      const bytes = Buffer.from(JSON.stringify({ seed: 2026, stock: plan.stock, trials: 1000000 }));
      // Keep the generated client beside its worker, outside dist and the SSR bundle.
      const url = pathToFileURL(resolve('forecast-worker/first-job/client.mjs')).href;
      const client: Client = await import(/* @vite-ignore */ url);
      const reply = await (save ? client.requestJobChecked : client.readJobStatusChecked)(
        id,
        bytes,
      );
      if (!reply.ok) {
        return reply.outcome === 'conflict'
          ? res.status(409).json({ status: 'conflict' })
          : unknown();
      }
      if (reply.receipt.status === 'pending') return res.status(202).json({ status: 'pending' });
      const result = await client.readJobResult(reply.receipt);
      return result.ok ? res.json({ status: 'succeeded', result: result.value }) : unknown();
    } catch {
      return unknown();
    }
  }

  app.post('/api/forecasts/:revision', handle);
  app.get('/api/forecasts/:revision', handle);
}
