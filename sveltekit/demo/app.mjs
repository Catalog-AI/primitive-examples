// The adapter runs in its own process. Restarting it really clears app memory.
import { once } from 'node:events';
import { createServer } from 'node:http';

const server = createServer().listen(Number(process.env.APP_PORT), '127.0.0.1');
await once(server, 'listening');
const port = server.address().port;
process.env.ORIGIN = 'http://127.0.0.1:' + port;
const { handler } = await import('../build/handler.js');
server.on('request', handler);
process.on('disconnect', () => process.exit());
process.send(port);
