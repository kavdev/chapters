import { spawn } from "node:child_process"
import { createRequire } from "node:module"

import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3"

import { PrismaClient } from "./generated/prisma/client"
import { databaseUrl, projectRoot } from "./paths"

export type Database = PrismaClient

export function openDatabase(): Database {
    return new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: databaseUrl() }) })
}

/**
 * Brings the database up to the schema in `prisma/migrations` by running `prisma migrate deploy`. It creates the
 * database on first start and does nothing when it is already current.
 */
export function applyMigrations(): Promise<void> {
    const prismaCli = createRequire(import.meta.url).resolve("prisma/build/index.js")

    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [prismaCli, "migrate", "deploy"], {
            cwd: projectRoot,
            stdio: ["ignore", "pipe", "pipe"],
        })

        let output = ""
        child.stdout.on("data", (chunk) => (output += String(chunk)))
        child.stderr.on("data", (chunk) => (output += String(chunk)))
        child.on("error", reject)
        child.on("close", (exitCode) => {
            if (exitCode === 0) {
                resolve()
            } else {
                reject(new Error(`prisma migrate deploy failed (${exitCode}):\n${output}`))
            }
        })
    })
}
