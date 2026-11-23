import { spawn } from "node:child_process"
import { readdir, rm } from "node:fs/promises"
import { homedir } from "node:os"
import { join, sep } from "node:path"

/** The command that runs Claude Code. `CHAPTERS_CLAUDE` names another one, which is how it is stood in for. */
function claudeCommand(): string {
    return process.env.CHAPTERS_CLAUDE ?? "claude"
}

/**
 * Removes what Claude Code kept of runs in folders under `parent` that are gone: a run's session, and even with
 * `--no-session-persistence` a note of each subagent, with the task it was given. Claude Code keeps them in its
 * projects folder, under the run's folder's path with every character but a letter or a digit made a dash.
 */
export async function forgetRunsInGoneFolders(parent: string): Promise<void> {
    const projects = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "projects")
    const nameOf = (path: string): string => path.replace(/[^A-Za-z0-9]/g, "-")
    const prefix = nameOf(`${parent}${sep}`)
    const present = new Set((await readdir(parent).catch(() => [])).map((name) => nameOf(join(parent, name))))

    for (const name of await readdir(projects).catch(() => [])) {
        if (name.startsWith(prefix) && !present.has(name)) {
            await rm(join(projects, name), { recursive: true, force: true })
        }
    }
}

export type ClaudeRun = {
    /** What Claude answered, as text. Empty when it was asked for an answer in a given shape. */
    result: string
    /** The answer in the shape `--json-schema` asked for. Null when no shape was asked for. */
    structuredOutput: unknown
    durationMilliseconds: number
    /** What the run would have cost at API prices, as Claude Code reports it. */
    costUsd: number | null
}

function parseJson(text: string): unknown {
    try {
        return JSON.parse(text)
    } catch {
        return null
    }
}

/**
 * Runs Claude Code headless, with the user's own login, and returns its answer: as text, or in the shape the
 * caller asked for with `--json-schema`.
 *
 * The prompt goes in on standard input, because it can be far longer than a command-line argument may be. The
 * caller chooses the tools and everything else through `args`; `--print` and the JSON output are added here.
 *
 * The time is measured here and not taken from Claude Code's own figure, which leaves out its subagents.
 */
export function runClaude(options: {
    args: readonly string[]
    workingDirectory: string
    prompt: string
    timeoutMilliseconds: number
}): Promise<ClaudeRun> {
    const startedAt = Date.now()

    return new Promise((resolve, reject) => {
        const child = spawn(claudeCommand(), ["--print", "--output-format", "json", ...options.args], {
            cwd: options.workingDirectory,
            stdio: ["pipe", "pipe", "pipe"],
        })
        const timer = setTimeout(() => {
            child.kill("SIGTERM")
            reject(
                new Error(`Claude Code took longer than ${options.timeoutMilliseconds / 60_000} minutes to answer.`),
            )
        }, options.timeoutMilliseconds)

        let output = ""
        let errorOutput = ""
        // Read as text, so a character that arrives in two pieces is not broken between them.
        child.stdout.setEncoding("utf8")
        child.stdout.on("data", (chunk) => (output += String(chunk)))
        child.stderr.on("data", (chunk) => (errorOutput += String(chunk)))
        child.on("error", (error) => {
            clearTimeout(timer)
            reject(new Error(`Could not start Claude Code. ${error.message}`))
        })
        child.on("close", () => {
            clearTimeout(timer)

            const answer = parseJson(output) as {
                is_error?: boolean
                result?: string
                structured_output?: unknown
                total_cost_usd?: number
                permission_denials?: { tool_name?: string; tool_input?: unknown }[]
            } | null
            // A tool Claude wanted and was refused is worth knowing about: the answer may be poorer for it.
            for (const denial of answer?.permission_denials ?? []) {
                console.warn(`Claude Code was refused ${denial.tool_name}: ${JSON.stringify(denial.tool_input)}`)
            }
            const text = typeof answer?.result === "string" ? answer.result : ""
            const structuredOutput = answer?.structured_output ?? null
            if (answer && !answer.is_error && (text.trim() !== "" || structuredOutput !== null)) {
                resolve({
                    result: text,
                    structuredOutput,
                    durationMilliseconds: Date.now() - startedAt,
                    costUsd: answer.total_cost_usd ?? null,
                })
            } else {
                const detail = answer?.result || errorOutput.trim() || output.trim().slice(0, 500)
                reject(new Error(`Claude Code did not answer. ${detail}`))
            }
        })

        child.stdin.end(options.prompt)
    })
}
