import app from './server';

// A loopback launcher for isolated API tests. Dopame owns the installed transport.
const server = Bun.serve({
  hostname: '127.0.0.1', port: Number(process.env.PORT || 3000),
  idleTimeout: 120, maxRequestBodySize: 256_000, fetch: app.fetch,
});
console.log(`Jan API at ${server.url}`);
