/** A readable stream, such as `process.stdin`, that says whether it is a terminal. */
export type FileListInput = AsyncIterable<string | Uint8Array> & { isTTY?: boolean };

/**
 * Reads NUL-separated paths (`git ... -z`, which never quotes a name) or one path per line,
 * ignoring empty entries and, between newlines, blank lines. Fails clearly when nothing was piped in.
 */
export async function readFileList(stdin: FileListInput): Promise<string[]> {
  if (stdin.isTTY)
    throw new Error(
      `prune reads the file list from stdin, NUL-separated or one path per line; pipe it in: git ls-tree -r -z --name-only --full-tree HEAD | agent-learnings prune '{"repository":"owner/name"}'`,
    );
  const decoder = new TextDecoder();
  let text = '';
  for await (const chunk of stdin)
    text += typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true });
  // git -z never pads a name, so an entry of only spaces is a real file; a blank line is not.
  const files = text.includes('\0')
    ? text.split('\0').filter((entry) => entry !== '')
    : text.split(/\r?\n/).filter((entry) => entry.trim() !== '');
  if (files.length === 0) throw new Error('prune received no file paths on stdin');
  return files;
}
