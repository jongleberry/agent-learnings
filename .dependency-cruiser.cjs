module.exports = {
  forbidden: [
    { name: 'no-circular', severity: 'error', from: {}, to: { circular: true } },
    {
      name: 'clients-do-not-import-server',
      severity: 'error',
      from: { path: '^src/(cli|mcp)' },
      to: { path: '^src/(server|store|api|embeddings)' },
    },
  ],
  options: { doNotFollow: { path: 'node_modules' }, tsConfig: { fileName: 'tsconfig.json' } },
};
