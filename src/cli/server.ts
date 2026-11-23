import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { openSync } from "node:fs"
import { mkdir, readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"

import { createTRPCClient, httpBatchLink } from "@trpc/client"

import { challengeAnswer } from "../server/browserAccess"
import { dataDirectory, LINK_HOST, projectRoot, serverLogFile, serverPort, tokenFile } from "../server/paths"
import type { AppRouter } from "../server/router"

import { isServiceInstalled, startService } from "./service"

/** Where the command line reaches the server. */
export const serverUrl = `http://127.0.0.1:${serverPort()}`

/** Where a link for a person points: the same server, by name. */
export const linkUrl = `http://${LINK_HOST}:${serverPort()}`

const START_TIMEOUT_MILLISECONDS = 30_000

/** Whether this Chapters server answers on its port, nothing does, or another program does. */
export type ServerState = "running" | "stopped" | "other"

/**
 * Asks whatever answers on the port to answer a new challenge with the token. Another program could have taken
 * the port while Chapters was down, so the token is sent only to a server that answers right.
 */
export async function serverState(): Promise<ServerState> {
    const challenge = randomBytes(16).toString("hex")
    const input = encodeURIComponent(JSON.stringify({ challenge }))
    let response: Response
    try {
        response = await fetch(`${serverUrl}/trpc/health?input=${input}`, { signal: AbortSignal.timeout(1500) })
    } catch {
        return "stopped"
    }

    const body = (await response.json().catch(() => null)) as { result?: { data?: { answer?: unknown } } } | null
    const token = await readToken().catch(() => null)
    const isOurs = token !== null && body?.result?.data?.answer === challengeAnswer(token, challenge)

    return isOurs ? "running" : "other"
}

export async function isServerRunning(): Promise<boolean> {
    return (await serverState()) === "running"
}

/** Why the command line stops when another program answers on the port. */
export const OTHER_PROGRAM_MESSAGE = `Another program answers at ${serverUrl}, and it couldn't show it is your Chapters server, so nothing was sent to it. A Chapters server from before an update can't either: restart it with chapters restart.`

/**
 * Starts the server if it isn't running and waits until it answers. With the service installed, systemd starts
 * it. Without, it is started as a detached child of this command, which lasts only as long as whatever ran the
 * command lets its children live: an agent thread or a terminal closing can take the server with it.
 */
export async function ensureServerRunning(): Promise<void> {
    const state = await serverState()
    if (state === "running") {
        return
    }
    if (state === "other") {
        throw new Error(OTHER_PROGRAM_MESSAGE)
    }

    if (isServiceInstalled()) {
        await startService()
    } else {
        await mkdir(dataDirectory(), { recursive: true, mode: 0o700 })
        const log = openSync(serverLogFile(), "a")
        const tsxCli = createRequire(import.meta.url).resolve("tsx/cli")
        const child = spawn(process.execPath, [tsxCli, join(projectRoot, "src", "server", "main.ts")], {
            cwd: projectRoot,
            detached: true,
            stdio: ["ignore", log, log],
        })
        child.unref()
    }

    const deadline = Date.now() + START_TIMEOUT_MILLISECONDS
    while (Date.now() < deadline) {
        if (await isServerRunning()) {
            return
        }
        await new Promise((resolve) => setTimeout(resolve, 250))
    }

    const whereToLook = isServiceInstalled() ? "journalctl --user -u chapters" : serverLogFile()
    throw new Error(`The Chapters server did not start. See ${whereToLook}.`)
}

export async function readToken(): Promise<string> {
    return (await readFile(tokenFile(), "utf8")).trim()
}

export async function readServerPid(): Promise<number | null> {
    try {
        const pid = Number((await readFile(join(dataDirectory(), "server.pid"), "utf8")).trim())

        return Number.isInteger(pid) ? pid : null
    } catch {
        return null
    }
}

export function createClient(token: string) {
    return createTRPCClient<AppRouter>({
        links: [httpBatchLink({ url: `${serverUrl}/trpc`, headers: { "x-chapters-token": token } })],
    })
}
