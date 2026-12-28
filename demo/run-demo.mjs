// npm run demo: the same script on the weak tests, then on the strong ones.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import './server.mjs'; // started once, shared by every rerun

for (const [name, title] of [
  ['weak', 'Tests that only check things are visible'],
  ['strong', 'The same tests, checking what the customer reads'],
]) {
  console.log(`\n=== ${title} (demo/tests/${name}.spec.ts) ===\n`);
  const script = 'skills/would-it-catch/run.mjs';
  const args = [script, `${name}.spec.ts`, '--jobs', '4', '--', '--config', 'demo/playwright.config.ts'];
  const [status] = await once(spawn(process.execPath, args, { stdio: 'inherit' }), 'close');
  if (status !== 0) process.exit(status ?? 2);
}
process.exit(0);
