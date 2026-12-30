// Exercise the deployment import maps in both hosted gates without changing
// package.json scripts, which would move the native runtime fingerprint.
// Registry downloads require a connected runner. Opt in locally with
// CHECK_EDGE_REGISTRIES=1 npm run test:config.
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';

const connected =
  process.env.GITHUB_ACTIONS === 'true' || process.env.CHECK_EDGE_REGISTRIES === '1';
function deno(...args) {
  execFileSync('deno', args, { stdio: 'inherit', timeout: 150000 });
}

// The workflows already check and lint tmdb-adapter and cover push-sender.
test('TMDB contract tests with deployment dependencies', { skip: !connected }, () => {
  const dir = 'supabase/functions/tmdb-adapter';
  deno(
    'test',
    '--allow-read=' + dir + '/similar-title.ts',
    '--no-prompt',
    '--config',
    dir + '/deno.json',
    dir,
  );
});

test('Letterboxd import contract with deployment dependencies', { skip: !connected }, () => {
  const dir = 'supabase/functions/letterboxd-import';
  const cfg = ['--config', dir + '/deno.json'];
  deno('check', ...cfg, dir + '/index.ts');
  deno('lint', ...cfg, dir);
  deno('run', '--no-prompt', ...cfg, 'supabase/tests/letterboxd-provider-fixture.mjs');
});
