import { spawnSync } from 'node:child_process';

/**
 * Run an ES module script in a fresh Node process where `@napi-rs/canvas`
 * cannot be resolved (as on a serverless host without the native binary).
 * TypeScript imports work through tsx. Returns stdout's last JSON line.
 */
export function runWithoutCanvas(script: string, cwd: string): { ok: boolean; out: unknown; stderr: string } {
  const prelude = `import { registerHooks } from 'node:module';
registerHooks({ resolve(spec, ctx, next) { if (spec === '@napi-rs/canvas' || spec.startsWith('@napi-rs/canvas-')) throw new Error("Cannot find module '" + spec + "'"); return next(spec, ctx); } });
`;
  const r = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', prelude + script], { cwd, encoding: 'utf8', timeout: 60_000 });
  const line = r.stdout.trim().split('\n').filter((l) => l.startsWith('{')).at(-1);
  return { ok: r.status === 0 && !!line, out: line ? JSON.parse(line) : null, stderr: r.stderr };
}
