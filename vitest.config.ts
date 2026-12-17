import { defineConfig } from 'vitest/config';

// Every test here checks pure functions, so test files can safely share workers.
export default defineConfig({ test: { isolate: false } });
