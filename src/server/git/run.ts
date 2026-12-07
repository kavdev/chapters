import { execFile } from "node:child_process"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

/** Large enough for the patch of a commit that touches generated files. */
const MAX_OUTPUT_BYTES = 256 * 1024 * 1024

/** How long a command may run before it is stopped. The longest is a fetch of a large repository. */
const TIMEOUT_MILLISECONDS = 10 * 60_000

export class CommandError extends Error {
    constructor(
        readonly command: string,
        readonly args: readonly string[],
        readonly exitCode: number | null,
        readonly stderr: string,
        /** What the command printed before it failed. GitHub's CLI prints what it did find, then fails. */
        readonly stdout: string = "",
    ) {
        super(`${command} ${args.join(" ")} failed (${exitCode ?? "no exit code"}): ${stderr.trim()}`)
        this.name = "CommandError"
    }
}

type RunOptions = {
    workingDirectory: string
    /** What the command reads on its standard input. Without it, the command finds its input empty. */
    input?: string
    timeoutMilliseconds?: number
    /** Variables added to the server's own for this one command. */
    environment?: Readonly<Record<string, string>>
}

function run(command: string, args: readonly string[], options: RunOptions): Promise<string> {
    const timeoutMilliseconds = options.timeoutMilliseconds ?? TIMEOUT_MILLISECONDS

    return new Promise((resolve, reject) => {
        const child = execFile(
            command,
            [...args],
            {
                cwd: options.workingDirectory,
                maxBuffer: MAX_OUTPUT_BYTES,
                encoding: "utf8",
                timeout: timeoutMilliseconds,
                // Without variables of its own, the command gets the server's, which is what leaving `env` out does.
                env: options.environment ? { ...process.env, ...options.environment } : undefined,
            },
            (error, stdout, stderr) => {
                if (error) {
                    const exitCode = typeof error.code === "number" ? error.code : null
                    const reason = error.killed
                        ? `It was stopped after ${timeoutMilliseconds / 1000} seconds.`
                        : stderr || error.message
                    reject(new CommandError(command, args, exitCode, reason, stdout))
                    return
                }

                resolve(stdout)
            },
        )
        // A command that reads its standard input would otherwise wait on it for good.
        child.stdin?.end(options.input)
    })
}

/**
 * Runs git against a repository's shared git directory, with no checkout involved. Reviews read commits, diffs and
 * refs this way, so they keep working after the worktree they were opened from is removed. Paths come back
 * unquoted, whatever the user's config says.
 */
export function runGit(gitDirectory: string, args: readonly string[]): Promise<string> {
    return run("git", ["--git-dir", gitDirectory, "-c", "core.quotepath=off", ...args], {
        workingDirectory: gitDirectory,
    })
}

/** Runs git against a repository's git directory with text on its standard input, for commands that read a list. */
export function runGitWithInput(gitDirectory: string, args: readonly string[], input: string): Promise<string> {
    return run("git", ["--git-dir", gitDirectory, "-c", "core.quotepath=off", ...args], {
        workingDirectory: gitDirectory,
        input,
    })
}

/**
 * Settings that stop git from running the user's signature checkers. A format can ask git to check a commit's
 * signature (`%G?`), and the commit and its signature may be a pull request's, made to be fed to them.
 */
export const WITHOUT_SIGNATURE_CHECKS = [
    "-c",
    "gpg.program=false",
    "-c",
    "gpg.ssh.program=false",
    "-c",
    "gpg.x509.program=false",
]

/**
 * Runs git against a repository's git directory from an empty folder, which git takes for the checkout. Only the
 * repository's history can be read this way, never a file on disk. For the commands Claude asks for.
 */
export async function runGitInEmptyFolder(
    gitDirectory: string,
    args: readonly string[],
    timeoutMilliseconds: number,
): Promise<string> {
    const folder = await mkdtemp(join(tmpdir(), "chapters-"))
    try {
        return await run(
            "git",
            [
                "--git-dir",
                gitDirectory,
                "--work-tree",
                folder,
                "-c",
                "core.quotepath=off",
                ...WITHOUT_SIGNATURE_CHECKS,
                ...args,
            ],
            { workingDirectory: folder, timeoutMilliseconds },
        )
    } finally {
        await rm(folder, { recursive: true, force: true })
    }
}

/**
 * Runs git inside a checkout, for the few questions that depend on one, such as which branch it is on. With
 * `environment`, these variables are added to the server's own for this one command.
 */
export function runGitInCheckout(
    directory: string,
    args: readonly string[],
    environment?: Readonly<Record<string, string>>,
): Promise<string> {
    return run("git", args, { workingDirectory: directory, environment })
}

/** Runs the GitHub CLI inside a checkout, with the user's own login. */
export function runGitHubCli(directory: string, args: readonly string[]): Promise<string> {
    return run("gh", args, { workingDirectory: directory })
}
