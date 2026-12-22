import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, it } from 'vitest';
import { errorText, json, makeMiniProject, SERVER_ROOT } from './helpers.js';

it('bounds file matching while the stdio server stays responsive', async () => {
  const mini = makeMiniProject();
  const client = new Client({ name: 'search-test', version: '1' });
  // Launch Node directly so the independent watchdog owns the actual server PID.
  const entry = process.env.TEST_BUILT_SEARCH
    ? [path.join(SERVER_ROOT, 'dist/index.js')]
    : ['--import', import.meta.resolve('tsx'), path.join(SERVER_ROOT, 'src/index.ts')];
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [...entry, '--project', mini.dir],
  });
  const watchdog = setTimeout(() => {
    if (transport.pid) process.kill(transport.pid, 'SIGKILL');
  }, 25_000);
  try {
    writeFileSync(path.join(mini.dir, 'sample.gd'), 'x.y\r\nxay\r\n  Echo Echo  \r\n');
    writeFileSync(path.join(mini.dir, 'a'.repeat(48) + '.txt'), 'a'.repeat(32) + '!');
    mkdirSync(path.join(mini.dir, '.godot'));
    writeFileSync(path.join(mini.dir, '.godot', 'export_credentials.cfg'), 'private-marker');
    await client.connect(transport);
    const search = (args: Record<string, unknown>) => client.callTool({ name: 'godot_files_search', arguments: args });
    const literal = json(await search({ query: 'X.Y', pattern: 's?m*.GD' }));
    expect(literal.matches).toEqual([{ path: 'res://sample.gd', line: 1, text: 'x.y' }]);
    expect(json(await search({ query: 'X.Y', case_sensitive: true })).count).toBe(0);
    const regex = json(await search({ query: '(?=Echo)(Echo) \\1', regex: true, max_results: 1 }));
    expect(regex.matches).toEqual([{ path: 'res://sample.gd', line: 3, text: 'Echo Echo' }]);
    expect(regex.truncated).toBe(true);
    expect(errorText(await search({ query: '[', regex: true }))).toContain('Invalid regular expression');
    expect(errorText(await search({ query: 'x', path: '../outside' }))).toContain('escapes the project');
    expect(json(await search({ query: 'private-marker', path: 'res://.godot' })).count).toBe(0);
    const pattern = '*a'.repeat(25) + 'b';
    expect(json(await client.callTool({ name: 'godot_files_list', arguments: { pattern } })).count).toBe(0);
    expect(json(await search({ query: 'x', pattern })).files_scanned).toBe(0);

    const slow = { query: '^(a+)+$', regex: true, pattern: '*.txt' };
    const pending = search(slow);
    const controller = new AbortController();
    const other = client.callTool({ name: 'godot_files_search', arguments: slow }, { signal: controller.signal });
    await delay(800);
    await client.ping({ timeout: 2000 });
    expect(errorText(await search({ query: 'x.y' }))).toContain('CONFLICT');
    controller.abort();
    await expect(other).rejects.toThrow();
    // The cancelled slot must become available while the first search is still busy.
    await expect.poll(async () => {
      const result = await search({ query: 'x.y' });
      return result.isError ? errorText(result) : json(result).count;
    }, { timeout: 3000, interval: 100 }).toBe(1);
    expect(errorText(await pending)).toContain('TIMEOUT');
    expect(json(await search({ query: 'x.y' })).count).toBe(1);
  } finally {
    await client.close();
    clearTimeout(watchdog);
    await mini.cleanup();
  }
}, 30_000);
