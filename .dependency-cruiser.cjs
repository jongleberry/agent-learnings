module.exports = {
  forbidden: [
    { name: 'no-circular', severity: 'error', from: {}, to: { circular: true } },
    {
      name: 'client-does-not-import-server',
      severity: 'error',
      from: { path: '^dist/client/' },
      to: { path: '^dist/server/' },
    },
    {
      name: 'server-does-not-import-client',
      severity: 'error',
      from: { path: '^dist/server/' },
      to: { path: '^dist/client/' },
    },
    {
      name: 'shared-does-not-import-client-or-server',
      severity: 'error',
      from: { path: '^dist/shared/' },
      to: { path: '^dist/(client|server)/' },
    },
  ],
  options: { doNotFollow: { path: 'node_modules' } },
};
