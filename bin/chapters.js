#!/usr/bin/env node
// Runs the TypeScript command line through tsx, so there is no separate build step for it.
import { spawnSync } from "node:child_process"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), "..")
const tsxCli = createRequire(import.meta.url).resolve("tsx/cli")
const commandLine = join(projectRoot, "src", "cli", "main.ts")

// tsx otherwise reads the tsconfig.json of the folder it is run from, which for a question's lookups is a pull
// request's files: its `paths` could swap a module of the command line for one of its own.
const result = spawnSync(process.execPath, [tsxCli, commandLine, ...process.argv.slice(2)], {
    stdio: "inherit",
    env: { ...process.env, TSX_TSCONFIG_PATH: join(projectRoot, "tsconfig.json") },
})
process.exit(result.status ?? 1)
