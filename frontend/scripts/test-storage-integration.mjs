import { execFileSync, spawnSync } from "node:child_process";

const local = JSON.parse(execFileSync("supabase", ["status", "-o", "json"], {
  encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
}));
if (!local.API_URL || !local.SECRET_KEY || !local.PUBLISHABLE_KEY) {
  throw new Error("Start the local Supabase stack before running integration tests.");
}
const tests = spawnSync("tsx", ["--test", "lib/storage/storage.test.ts"], {
  stdio: "inherit",
  env: {
    ...process.env,
    TEST_SUPABASE_URL: local.API_URL,
    TEST_SUPABASE_SECRET_KEY: local.SECRET_KEY,
    TEST_SUPABASE_ANON_KEY: local.PUBLISHABLE_KEY,
  },
});
process.exitCode = tests.status ?? 1;
