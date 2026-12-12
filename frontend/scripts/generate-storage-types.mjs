import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const types = execFileSync("supabase", ["gen", "types", "typescript", "--local", "--schema", "public"], {
  encoding: "utf8",
  stdio: ["ignore", "pipe", "inherit"],
});
writeFileSync(new URL("../lib/storage/database.types.ts", import.meta.url), types.replace(/[\t ]+$/gm, ""));
