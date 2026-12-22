/**
 * Test helpers: start the real server over stdio (through tsx, so tests run
 * against the TypeScript source) and connect an MCP client to it.
 */

import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ROOT = path.resolve(here, '..', '..');
export const REPO_ROOT = path.resolve(SERVER_ROOT, '..');
export const SAMPLE_PROJECT = path.join(REPO_ROOT, 'examples', 'sample_project');
const TSX = path.join(SERVER_ROOT, 'node_modules', '.bin', 'tsx');

/** Godot binary for e2e tests (tests needing Godot are skipped without it). */
export const GODOT_BIN = process.env.GODOT_BIN ?? process.env.GODOT_PATH;

/** Editor settings and serialization depend on the running engine, not project.godot. */
export function engineMinor(): string {
  const version = execFileSync(GODOT_BIN!, ['--headless', '--version'], { encoding: 'utf8', timeout: 20_000 });
  const minor = /^(\d+\.\d+)/.exec(version.trim())?.[1];
  if (!minor) throw new Error('Cannot identify Godot editor settings version');
  return minor;
}

/**
 * Delete a temp folder (async: await it in afterAll).
 *
 * On Windows, deleting a project right after the Godot editor that used it exits fails with
 * EPERM for a few seconds, even when no process visibly holds a handle (verified on
 * Windows 11 with Godot 4.7.2 and Node 24.19). Node's retry options cover that gap, but only
 * in fs.promises.rm: since Node 23 fs.rmSync is implemented in C++ and, on Windows, threw
 * this EPERM at once without retrying, while fs.promises.rm with the same options retried
 * and succeeded after about 3 s. On Linux/macOS the first attempt succeeds, so this costs
 * nothing there. Linear backoff: 200 ms, 400 ms, ... (about 11 s in total).
 */
export async function removeDir(dir: string): Promise<void> {
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}

/**
 * Kill a process and wait (up to timeoutMs) until it has actually exited.
 * process.kill(pid, 0) throws ESRCH once the pid is gone; it sends no signal.
 */
export async function killAndWait(pid: number, timeoutMs = 10_000): Promise<void> {
  try {
    process.kill(pid);
  } catch {
    return; // already gone
  }
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      process.kill(pid, 0);
    } catch {
      return;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
}

export type Era = 'legacy' | 'modern';

export interface StartOptions {
  project: string;
  era?: Era;
  env?: Record<string, string>;
  args?: string[];
  /**
   * Make the test client declare form elicitation and answer every
   * elicitation/create with this function (e.g. accept or decline).
   */
  onElicit?: (message: string) => { action: 'accept' | 'decline' | 'cancel'; content?: Record<string, unknown> };
}

export async function startServer(opts: StartOptions) {
  const transport = new StdioClientTransport({
    command: TSX,
    args: [path.join(SERVER_ROOT, 'src', 'index.ts'), '--project', opts.project, ...(opts.args ?? [])],
    env: { ...(process.env as Record<string, string>), GODOT_MCP_LOG_LEVEL: 'warn', ...(GODOT_BIN ? { GODOT_PATH: GODOT_BIN } : {}), ...opts.env },
    stderr: 'inherit',
  });
  const client = new Client(
    { name: 'godot-mcp-tests', version: '0.0.0' },
    {
      ...(opts.era === 'modern' ? { versionNegotiation: { mode: { pin: '2026-07-28' as const } } } : {}),
      ...(opts.onElicit ? { capabilities: { elicitation: { form: {} } } } : {}),
    },
  );
  if (opts.onElicit) {
    const answer = opts.onElicit;
    client.setRequestHandler('elicitation/create', async (req) => answer(String((req.params as { message?: string }).message ?? '')) as never);
  }
  await client.connect(transport);
  return client;
}

/** A throwaway project folder with just a project.godot (no Godot needed). */
export function makeMiniProject(): { dir: string; cleanup: () => Promise<void> } {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'godot-mcp-mini-'));
  writeFileSync(
    path.join(dir, 'project.godot'),
    [
      'config_version=5',
      '',
      '[application]',
      'config/name="Mini"',
      'run/main_scene="res://main.tscn"',
      'config/features=PackedStringArray("4.7", "Forward Plus")',
      '',
      '[autoload]',
      'Game="*res://game.gd"',
      '',
      '[input]',
      'jump={',
      '"deadzone": 0.2,',
      '"events": []',
      '}',
      '',
    ].join('\n'),
  );
  writeFileSync(path.join(dir, 'game.gd'), 'extends Node\n\nfunc _ready() -> void:\n\tprint("hi")\n');
  return { dir, cleanup: () => removeDir(dir) };
}

/** Copy the sample project (with the addon synced in) to a temp folder. */
export function copySampleProject(): { dir: string; cleanup: () => Promise<void> } {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'godot-mcp-sample-'));
  // Skip the sample's local .godot/ import cache (left by scripts/test-gdscript.sh): it can
  // be stale (e.g. missing newly added assets), and a fresh copy is what users have after
  // cloning. The server imports a project without .godot/ by itself.
  cpSync(SAMPLE_PROJECT, dir, { recursive: true, filter: (src) => path.basename(src) !== '.godot' });
  // The addon lives at the repo root; the sample project gets a copy.
  cpSync(path.join(REPO_ROOT, 'addons', 'godot_mcp'), path.join(dir, 'addons', 'godot_mcp'), { recursive: true });
  return { dir, cleanup: () => removeDir(dir) };
}

/** Parse the JSON text block of a tool result. */
export function json(result: unknown): any {
  const r = result as { content: { type: string; text?: string }[]; isError?: boolean };
  const text = r.content.find((c) => c.type === 'text')?.text ?? '';
  if (r.isError) throw new Error(`Tool returned error: ${text}`);
  return JSON.parse(text);
}

export function errorText(result: unknown): string {
  const r = result as { content: { type: string; text?: string }[]; isError?: boolean };
  if (!r.isError) throw new Error('Expected an error result');
  return r.content.find((c) => c.type === 'text')?.text ?? '';
}
