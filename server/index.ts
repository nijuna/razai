import { createApp, originsFromEnv } from './app.js';

const port = Number(process.env.PORT ?? 8787);
const trustProxy = process.env.TRUST_PROXY;
const app = createApp({
  allowedOrigins: originsFromEnv(),
  ...(trustProxy !== undefined ? { trustProxy: /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy === 'true' } : {}),
});
app.listen(port, () => {
  // Log only the port; never request data (design §7.3).
  console.log(`razai-api listening on :${port}`);
});
