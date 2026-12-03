#!/usr/bin/env node
import { runCli } from './cli-core.mjs';

runCli(process.argv.slice(2)).then(
  (output) => {
    if (output !== undefined) process.stdout.write(`${output}\n`);
    return undefined;
  },
  (error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
    return undefined;
  },
);
