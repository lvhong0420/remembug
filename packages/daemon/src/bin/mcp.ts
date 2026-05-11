#!/usr/bin/env node
/**
 * `remembug-mcp` entry point. Launched by Claude Code via `~/.claude/mcp.json`.
 * Reads/writes the same SQLite store as the daemon.
 */
import { remembugPaths, ensurePaths } from '../config.js';
import { startMcpServer } from '../mcp/server.js';

const paths = ensurePaths(remembugPaths());

startMcpServer({ dbPath: paths.db }).catch((e) => {
  console.error('[remembug-mcp] failed to start:', e);
  process.exit(1);
});
