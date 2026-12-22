import { toOpError } from '../errors.js';
import { searchProject } from './files.js';
import type { SearchReply, SearchRequest } from './runSearch.js';

process.once('message', async ({ args, projectPath }: SearchRequest) => {
  let reply: SearchReply;
  try {
    reply = { result: await searchProject(args, projectPath) };
  } catch (err) {
    const { code, message } = toOpError(err);
    reply = { code, message };
  }
  process.send!(reply, () => process.disconnect!());
});
