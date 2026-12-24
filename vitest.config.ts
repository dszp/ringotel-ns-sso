import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // `cloudflare:workers` exists only inside workerd; the tests run under Node.
    alias: { 'cloudflare:workers': new URL('./src/test-stubs/cloudflare-workers.ts', import.meta.url).pathname },
  },
});
