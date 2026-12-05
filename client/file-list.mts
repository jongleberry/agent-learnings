/** A readable stream, such as `process.stdin`, that says whether it is a terminal. */
export type FileListInput = AsyncIterable<string | Uint8Array> & { isTTY?: boolean };

/** Reads one path per line, ignoring blank lines. Fails clearly when nothing was piped in. */
export async function readFileList(stdin: FileListInput): Promise<string[]> {
  if (stdin.isTTY)
    throw new Error(
      `prune reads the file list from stdin, one path per line; pipe it in: git -c core.quotePath=false ls-files | agent-learnings prune '{"repository":"owner/name"}'`,
    );
  const decoder = new TextDecoder();
  let text = '';
  for await (const chunk of stdin)
    text += typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true });
  const files = text.split(/\r?\n/).filter((line) => line.trim() !== '');
  if (files.length === 0) throw new Error('prune received no file paths on stdin');
  return files;
}
