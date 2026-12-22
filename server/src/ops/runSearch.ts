import { fork } from 'node:child_process';
import { OpError, type ErrorCode } from '../errors.js';
import type { SearchArgs } from './files.js';
import type { OpResult } from './types.js';

export type SearchRequest = { args: SearchArgs; projectPath: string };
export type SearchReply = { result: OpResult } | { code: ErrorCode; message: string };

const SEARCH_MS = 5000;
let active = 0;

// A timer in the matching process cannot interrupt RegExp.test(). Keep one
// deadline here for startup, traversal, compilation and all lines combined.
export async function runSearch(args: SearchArgs, projectPath: string, signal?: AbortSignal): Promise<OpResult> {
  const cancelled = () => new OpError('CANCELLED', 'File search cancelled.');
  if (signal?.aborted) throw cancelled();
  if (active >= 2) throw new OpError('CONFLICT', 'Two file searches are already running. Retry shortly.');
  active++;
  try {
    return await new Promise<OpResult>((resolve, reject) => {
      const source = import.meta.url.endsWith('.ts');
      const entry = new URL(source ? './searchChild.ts' : './searchChild.js', import.meta.url);
      const child = fork(entry, {
        execArgv: ['--max-old-space-size=128', ...(source ? ['--import', import.meta.resolve('tsx')] : [])],
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      });
      let failure: Error | undefined;
      let result: OpResult | undefined;
      const kill = () => child.kill('SIGKILL');
      let stopping = false;
      const stop = (err: Error) => {
        if (stopping) return;
        stopping = true;
        failure ??= err;
        kill();
      };
      const abort = () => stop(cancelled());
      const timer = setTimeout(() => stop(new OpError('TIMEOUT', 'Search exceeded 5 seconds. Simplify the query or narrow the folder.')), SEARCH_MS);
      signal?.addEventListener('abort', abort, { once: true });
      process.once('exit', kill);
      child.on('error', stop);
      child.once('message', (reply: SearchReply) => {
        if ('result' in reply) result = reply.result;
        else failure ??= new OpError(reply.code, reply.message);
      });
      // Hold the concurrency slot until the OS has reaped the child.
      child.once('close', () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        process.off('exit', kill);
        if (failure) reject(failure);
        else if (result) resolve(result);
        else reject(new OpError('INTERNAL', 'File search process exited unexpectedly.'));
      });
      child.send({ args, projectPath } satisfies SearchRequest, (err) => {
        if (err) stop(err);
      });
    });
  } finally {
    active--;
  }
}
