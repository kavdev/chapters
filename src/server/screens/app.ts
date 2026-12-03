import { spawn, type ChildProcess } from "node:child_process"
import { appendFile, open, readFile, rm, writeFile } from "node:fs/promises"
import { createServer } from "node:net"
import { join } from "node:path"

import { appLogFile, recipeDirectory, runDirectory } from "./files"
import type { Recipe } from "./recipe"

/** How long the app has to stop after it is asked to, before it is killed. */
const STOP_GRACE_MILLISECONDS = 10_000
/** How often the app is asked whether it is up yet, and how long one asking may take. */
const READY_POLL_MILLISECONDS = 1_000
const READY_REQUEST_TIMEOUT_MILLISECONDS = 5_000
/** How many lines of the app's log a failed run keeps to show. */
const LOG_TAIL_LINES = 60

export type Side = "before" | "after"

/** What every command of one run is told about it, through its environment. */
export type RunContext = {
    runId: string
    repositoryName: string
    checkout: string
    mainCheckout: string
    port: number
}

/** An error from one of the recipe's commands. Its run keeps the end of the app's log to show with it. */
export class RecipeCommandError extends Error {
    override name = "RecipeCommandError"
}

/**
 * Runs the recipe's commands for one run and keeps track of every process they start, so that all of them can be
 * stopped at the end, after a cancel, or after the server itself stopped mid-run.
 *
 * Each command is started in a process group of its own. Stopping the group stops what the command started too,
 * such as the worker processes of a dev server.
 */
export class AppProcesses {
    private readonly groups = new Set<number>()
    private app: ChildProcess | null = null

    constructor(
        private readonly context: RunContext,
        private readonly signal: AbortSignal,
    ) {}

    /** Runs a command to its end. Its output goes to the app's log, or is returned when `keepOutput` is set. */
    async run(label: string, command: string, side: Side, keepOutput = false): Promise<string> {
        const child = await this.spawn(label, command, side, keepOutput)
        let output = ""
        child.stdout?.setEncoding("utf8")
        child.stdout?.on("data", (chunk) => (output += String(chunk)))

        const exitCode = await exitOf(child, this.signal)
        this.forget(child)
        if (exitCode !== 0) {
            throw new RecipeCommandError(`The recipe's ${label} command exited with ${exitCode ?? "a signal"}.`)
        }

        return output
    }

    /**
     * Starts the app and waits until it answers on the recipe's ready path. It fails at once if the app exits
     * before that, and when it has not answered within the recipe's timeout.
     */
    async start(recipe: Recipe, side: Side): Promise<void> {
        const app = await this.spawn("start", recipe.start, side, false)
        this.app = app
        let exitCode: number | null | undefined
        app.once("exit", (code) => (exitCode = code))
        app.once("error", () => (exitCode = null))

        const url = `${baseUrlOf(this.context.port)}${recipe.ready.path}`
        const deadline = Date.now() + recipe.ready.timeoutSeconds * 1000
        while (Date.now() < deadline) {
            this.signal.throwIfAborted()
            if (exitCode !== undefined) {
                throw new RecipeCommandError(
                    `The recipe's start command exited with ${exitCode ?? "a signal"} before the app answered.`,
                )
            }
            if (await answers(url)) {
                return
            }
            await new Promise((resolve) => setTimeout(resolve, READY_POLL_MILLISECONDS))
        }

        throw new RecipeCommandError(
            `The app did not answer at ${recipe.ready.path} within ${recipe.ready.timeoutSeconds} seconds.`,
        )
    }

    /** Stops the app started by `start`, and waits until it is gone. */
    async stopApp(): Promise<void> {
        const app = this.app
        this.app = null
        if (app) {
            await stopGroup(app)
            this.forget(app)
        }
    }

    /** Stops everything this run started that is still running. */
    async stopAll(): Promise<void> {
        await this.stopApp()
        for (const groupId of this.groups) {
            killGroup(groupId, "SIGKILL")
        }
        this.groups.clear()
        await this.writePidFile()
    }

    private async spawn(label: string, command: string, side: Side, keepOutput: boolean): Promise<ChildProcess> {
        const logFile = appLogFile(this.context.runId)
        await appendFile(logFile, `\n$ ${label} (${side}): ${command}\n`)
        const log = await open(logFile, "a")
        try {
            const child = spawn(recipeShell(), ["-lc", command], {
                cwd: this.context.checkout,
                env: { ...process.env, ...environmentOf(this.context, side) },
                stdio: ["ignore", keepOutput ? "pipe" : log.fd, log.fd],
                detached: true,
            })
            if (child.pid !== undefined) {
                this.groups.add(child.pid)
                await this.writePidFile()
            }

            return child
        } finally {
            // The child holds its own copy of the log's descriptor.
            await log.close()
        }
    }

    private forget(child: ChildProcess): void {
        if (child.pid !== undefined) {
            this.groups.delete(child.pid)
            void this.writePidFile()
        }
    }

    /**
     * Kept on disk so that a server that stopped mid-run can stop what the run left running when it starts again.
     * A run's directory that is gone has nothing left to stop, so failing to write there is let pass.
     */
    private writePidFile(): Promise<void> {
        return writeFile(
            pidFile(this.context.runId),
            [...this.groups].map((groupId) => `${groupId}\n`).join(""),
        ).catch(() => undefined)
    }
}

/**
 * The shell the recipe's commands run in: the login shell of whoever runs the server, whose profile is what puts
 * node, python and the like on the PATH.
 */
function recipeShell(): string {
    return process.env.SHELL || "/bin/sh"
}

/** The address the app answers on during a run. */
export function baseUrlOf(port: number): string {
    return `http://localhost:${port}`
}

export function environmentOf(context: RunContext, side: Side): Record<string, string> {
    return {
        CHAPTERS_PORT: String(context.port),
        CHAPTERS_SIDE: side,
        CHAPTERS_RUN_ID: context.runId,
        CHAPTERS_CHECKOUT: context.checkout,
        CHAPTERS_MAIN_CHECKOUT: context.mainCheckout,
        CHAPTERS_RECIPE_DIR: recipeDirectory(context.repositoryName),
    }
}

function pidFile(runId: string): string {
    return join(runDirectory(runId), "app.pid")
}

/** Kills the process groups a run's pid file lists, for a run that a stopped server left behind. */
export async function killLeftoverProcesses(runId: string): Promise<void> {
    const text = await readFile(pidFile(runId), "utf8").catch(() => "")
    for (const line of text.split("\n")) {
        const groupId = Number(line)
        if (Number.isInteger(groupId) && groupId > 1) {
            killGroup(groupId, "SIGKILL")
        }
    }
    await rm(pidFile(runId), { force: true })
}

/** The last lines the app's commands wrote, or null when they wrote nothing. */
export async function readLogTail(runId: string): Promise<string | null> {
    const text = await readFile(appLogFile(runId), "utf8").catch(() => "")
    const tail = text.trimEnd().split("\n").slice(-LOG_TAIL_LINES).join("\n").trim()

    return tail === "" ? null : tail
}

/** A port nothing listens on now, asked of the system by listening on port 0 for a moment. */
export function findFreePort(): Promise<number> {
    return new Promise((resolve, reject) => {
        const server = createServer()
        server.once("error", reject)
        server.listen(0, "127.0.0.1", () => {
            const address = server.address()
            server.close(() => (typeof address === "object" && address ? resolve(address.port) : reject()))
        })
    })
}

/** Any answer below 500 means the app is up: a redirect to a login page, or a 404 for a path it doesn't know. */
async function answers(url: string): Promise<boolean> {
    try {
        const response = await fetch(url, {
            redirect: "manual",
            signal: AbortSignal.timeout(READY_REQUEST_TIMEOUT_MILLISECONDS),
        })

        return response.status < 500
    } catch {
        return false
    }
}

/** Waits for a command to exit. A cancelled run stops it and gives up waiting. */
function exitOf(child: ChildProcess, signal: AbortSignal): Promise<number | null> {
    return new Promise((resolve, reject) => {
        const onAbort = (): void => {
            void stopGroup(child)
            reject(signal.reason)
        }
        signal.addEventListener("abort", onAbort, { once: true })
        child.once("error", (error) => {
            signal.removeEventListener("abort", onAbort)
            reject(new RecipeCommandError(`Could not run a recipe command. ${error.message}`))
        })
        child.once("exit", (exitCode) => {
            signal.removeEventListener("abort", onAbort)
            resolve(exitCode)
        })
    })
}

/** Asks a process group to stop, and kills it when it has not stopped after a grace period. */
async function stopGroup(child: ChildProcess): Promise<void> {
    if (child.pid === undefined) {
        return
    }

    const exited = child.exitCode !== null || child.signalCode !== null
    if (!exited) {
        const gone = new Promise<void>((resolve) => child.once("exit", () => resolve()))
        killGroup(child.pid, "SIGTERM")
        await Promise.race([gone, new Promise((resolve) => setTimeout(resolve, STOP_GRACE_MILLISECONDS))])
    }
    // What the command started may outlive it, still in its group.
    killGroup(child.pid, "SIGKILL")
}

function killGroup(groupId: number, signal: NodeJS.Signals): void {
    try {
        process.kill(-groupId, signal)
    } catch {
        // The group is already gone.
    }
}
