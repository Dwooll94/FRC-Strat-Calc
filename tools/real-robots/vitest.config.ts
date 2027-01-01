// Runs the real-robot pipeline scripts (not part of `npm test`):
//   npx vitest run --config tools/real-robots/vitest.config.ts calibrate
//   npx vitest run --config tools/real-robots/vitest.config.ts correlate
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['tools/real-robots/*.run.ts'], testTimeout: 1_800_000 },
});
