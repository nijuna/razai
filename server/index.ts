import { createApp } from './app.js';

const port = Number(process.env.PORT ?? 8787);
createApp().listen(port, () => {
  // Log only the port; never request data (design §7.3).
  console.log(`razai-api listening on :${port}`);
});
