#!/usr/bin/env node
/**
 * `remembug-daemon` entry point. Run by `remembug daemon start`.
 *
 * Writes a pidfile at startup so `remembug daemon stop` can find us. The
 * pidfile is removed on any clean exit path (SIGTERM/SIGINT or the
 * fatal-error branch in `main`).
 */
import { writeFileSync, unlinkSync, existsSync } from 'node:fs';
import { remembugPaths, ensurePaths } from '../config.js';
import { startDaemon } from '../index.js';

async function main(): Promise<void> {
  const paths = ensurePaths(remembugPaths());
  const ctx = await startDaemon();
  writeFileSync(paths.pidFile, String(process.pid), { mode: 0o600 });
  console.log(`[remembug] daemon listening on http://127.0.0.1:${ctx.port}`);

  const shutdown = (): void => {
    if (existsSync(paths.pidFile)) {
      try {
        unlinkSync(paths.pidFile);
      } catch {
        // pidfile may already be gone if `remembug daemon stop` raced us
      }
    }
    void ctx.stop().finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((e) => {
  console.error('[remembug] daemon failed to start:', e);
  process.exit(1);
});
