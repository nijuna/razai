import { fileURLToPath } from 'node:url';

const r = (p: string): string => fileURLToPath(new URL(p, import.meta.url));

/** Path aliases shared by Vite and Vitest. Keep in sync with tsconfig.app.json `paths`. */
export const aliases = {
  '@core': r('./src/core'),
  '@data': r('./src/data'),
  '@features': r('./src/features'),
  '@ui': r('./src/ui'),
  '@app': r('./src/app'),
  '@shared': r('./shared'),
};
