// Use only in a fresh workspace. This local test has one synthetic approved plan.
import { once } from 'node:events';
import express from 'express';
import { mountForecast } from './src/forecast.ts';

const command = process.argv[2];
if (command !== 'save' && command !== 'check') throw Error('Use save or check');
const app = express();
mountForecast(app, async (_req, revision, action) =>
  revision === 'r1' && command === action ? { owner: 'demo', revision, stock: 350 } : null,
);

const server = app.listen(0, '127.0.0.1');
try {
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('Expected a TCP address');
  const response = await fetch(`http://127.0.0.1:${address.port}/api/forecasts/r1`, {
    method: command === 'save' ? 'POST' : 'GET',
  });
  console.log(response.status, await response.json());
  if (!response.ok) process.exitCode = 1;
} finally {
  await server[Symbol.asyncDispose]();
}
