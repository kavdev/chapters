import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdir, readdir, readFile, readlink, stat, symlink, utimes } from "node:fs/promises"
import { basename, join } from "node:path"

import { runGit, runGitInCheckout } from "./git/run"
import { dataDirectory } from "./paths"

/** An editor checkout that was not opened from Chapters for this long is removed. */
const UNUSED_AFTER_MILLISECONDS = 24 * 60 * 60 * 1000
const CLEANUP_EVERY_MILLISECONDS = 60 * 60 * 1000

function worktreesDirectory(): string {
    return join(dataDirectory(), "worktrees")
}

/**
 * Whether some running process is working in a directory: its working directory is inside it, or the path is on
 * its command line. An editor with the folder open shows up this way through the terminals, language servers
 * and file watchers it starts there. Read from `/proc`, so on a system without it nothing counts as in use.
 */
async function isDirectoryInUse(directory: string): Promise<boolean> {
    const processIds = (await readdir("/proc").catch(() => [])).filter((name) => /^\d+$/.test(name))

    for (const processId of processIds) {
        const [workingDirectory, commandLine] = await Promise.all([
            readlink(`/proc/${processId}/cwd`).catch(() => ""),
            readFile(`/proc/${processId}/cmdline`, "utf8").catch(() => ""),
        ])
        if (
            workingDirectory === directory ||
            workingDirectory.startsWith(`${directory}/`) ||
            commandLine.includes(directory)
        ) {
            return true
        }
    }

    return false
}

/**
 * Removes the editor checkouts that were not opened from Chapters for a day and that nothing is working in. Git
 * refuses to remove a worktree with changes in it, and that refusal is left to stand: such a checkout is kept.
 */
async function removeUnusedEditorCheckouts(): Promise<void> {
    const names = await readdir(worktreesDirectory()).catch(() => [])

    for (const name of names) {
        const directory = join(worktreesDirectory(), name)
        try {
            const details = await stat(directory)
            if (Date.now() - details.mtimeMs < UNUSED_AFTER_MILLISECONDS || (await isDirectoryInUse(directory))) {
                continue
            }

            const gitDirectory = await runGitInCheckout(directory, [
                "rev-parse",
                "--path-format=absolute",
                "--git-common-dir",
            ])
            await runGit(gitDirectory.trim(), ["worktree", "remove", directory])
        } catch {
            // In use, changed, or not a worktree any more. Left alone either way.
        }
    }
}

/** Runs the cleanup now and then every hour for as long as the server runs. */
export function keepEditorCheckoutsTidy(): void {
    void removeUnusedEditorCheckouts()
    setInterval(() => void removeUnusedEditorCheckouts(), CLEANUP_EVERY_MILLISECONDS).unref()
}

/** The command that opens a folder in the user's editor. VS Code's `code` unless CHAPTERS_EDITOR says otherwise. */
function editorCommand(): string {
    return process.env.CHAPTERS_EDITOR ?? "code"
}

/**
 * Opens the repository as it was at a commit in the user's editor, for digging further than the review page goes:
 * the editor's own search, go to definition, blame.
 *
 * The commit is checked out as a detached worktree under Chapters' data directory, so the user's own checkouts
 * and branches are untouched. One worktree is kept per commit and reused. It gets a link to the main checkout's
 * `.env`, as this user's worktrees do, so tooling in the editor finds its settings.
 */
export async function openCommitInEditor(gitDirectory: string, checkoutPath: string, sha: string): Promise<string> {
    const directory = join(worktreesDirectory(), `${basename(checkoutPath)}-${sha.slice(0, 10)}`)

    if (existsSync(directory)) {
        // Opening it again counts as use, which is what the cleanup goes by.
        const now = new Date()
        await utimes(directory, now, now).catch(() => undefined)
    } else {
        await mkdir(worktreesDirectory(), { recursive: true })
        await runGit(gitDirectory, ["worktree", "add", "--detach", directory, sha])

        const environmentFile = join(checkoutPath, ".env")
        if (existsSync(environmentFile)) {
            await symlink(environmentFile, join(directory, ".env")).catch(() => undefined)
        }
    }

    await new Promise<void>((resolve, reject) => {
        const child = spawn(editorCommand(), [directory], { stdio: "ignore" })
        child.on("error", (error) => reject(new Error(`Could not start the editor. ${error.message}`)))
        child.on("exit", (exitCode) => {
            if (exitCode === 0) {
                resolve()
            } else {
                reject(new Error(`The editor command exited with ${exitCode ?? "no exit code"}.`))
            }
        })
    })

    return directory
}
