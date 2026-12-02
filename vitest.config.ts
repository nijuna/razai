import { defineConfig } from 'vitest/config';
import { aliases } from './aliases.ts';

export default defineConfig({
  resolve: { alias: aliases },
  test: {
    coverage: {
      provider: 'v8',
      include: ['src/core/**/*.ts', 'server/lib/**/*.ts'],
      exclude: ['**/*.test.ts', '**/*.d.ts'],
      reporter: ['text-summary', 'json-summary', 'json'],
      reportsDirectory: 'coverage',
    },
    projects: [
      {
        extends: true,
        test: {
          name: 'core',
          environment: 'node',
          include: ['src/core/**/*.test.ts', 'tests/core/**/*.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'server',
          environment: 'node',
          include: ['server/**/*.test.ts', 'shared/**/*.test.ts', 'tests/deploy/**/*.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'ui',
          environment: 'jsdom',
          include: ['src/data/**/*.test.ts', 'src/features/**/*.test.{ts,tsx}', 'src/app/**/*.test.{ts,tsx}', 'src/ui/**/*.test.{ts,tsx}', 'tests/ui/**/*.test.{ts,tsx}', 'tests/security/**/*.test.{ts,tsx}'],
          testTimeout: 15000,
          setupFiles: ['tests/setup-ui.ts'],
        },
      },
    ],
  },
});
