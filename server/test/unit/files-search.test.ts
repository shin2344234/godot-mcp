import { expect, it } from 'vitest';
import { filesList, filesSearch } from '../../src/ops/files.js';
import { runSearch } from '../../src/ops/runSearch.js';

it('rejects oversized queries and filename patterns at the tool boundary', () => {
  const pattern = '*'.repeat(513);
  expect(filesList.input.safeParse({ pattern }).success).toBe(false);
  expect(filesSearch.input.safeParse({ query: 'ok', pattern }).success).toBe(false);
  expect(filesSearch.input.safeParse({ query: 'x'.repeat(4097) }).success).toBe(false);
});

it('limits concurrent children and releases slots on cancellation', async () => {
  const controller = new AbortController();
  const start = () => runSearch(filesSearch.input.parse({ query: 'ok' }), process.cwd(), controller.signal);
  const first = expect(start()).rejects.toMatchObject({ code: 'CANCELLED' });
  const second = expect(start()).rejects.toMatchObject({ code: 'CANCELLED' });
  await expect(start()).rejects.toMatchObject({ code: 'CONFLICT' });
  controller.abort();
  await Promise.all([first, second]);
  await expect(start()).rejects.toMatchObject({ code: 'CANCELLED' });
  const next = new AbortController();
  const pending = runSearch(filesSearch.input.parse({ query: 'ok' }), process.cwd(), next.signal);
  next.abort();
  await expect(pending).rejects.toMatchObject({ code: 'CANCELLED' });
});
