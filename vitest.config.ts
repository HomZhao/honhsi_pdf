import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    // Worker threads avoid spawning child processes, which also makes the suite work in
    // restricted sandboxes and CI environments.
    pool: 'threads',
  },
});
