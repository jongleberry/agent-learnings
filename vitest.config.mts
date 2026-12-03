import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      include: ['client/**/*.mts', 'server/**/*.mts', 'shared/**/*.mts'],
      reporter: ['text', 'lcov'],
      thresholds: { perFile: true, lines: 100, branches: 100, functions: 100, statements: 100 },
    },
  },
});
