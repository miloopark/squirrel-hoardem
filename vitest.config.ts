import { defineConfig } from 'vitest/config';

// Test files can safely share workers: most check pure functions, and the database
// tests open their own private in-memory Postgres.
export default defineConfig({ test: { isolate: false } });
