import { watch, type FSWatcher } from "node:fs"

/** Git rewrites several ref files during one rebase, so changes are gathered for a moment before reacting. */
const SETTLE_MILLISECONDS = 200

/**
 * File events can be missed (a watcher error, an unusual filesystem), so refs are also rechecked on a timer: once
 * a minute, which is how often everything else here is asked again.
 */
const RECHECK_MILLISECONDS = 60_000

/**
 * Whether a change to this path inside a git directory means a ref may have moved.
 *
 * The reflogs are the dependable signal. Git updates a ref by writing a new file and renaming it over the old
 * one, and after the first such replacement Node's recursive watcher stops reporting that ref file (seen on
 * Linux with Node 24). A reflog is appended to in place on every update of a branch, a remote-tracking ref or
 * HEAD, so its change event always arrives. The ref files themselves are still matched, for the first update and
 * for refs that keep no log. Object files, the index and lock files are ignored.
 */
export function isRefChange(relativePath: string | null): boolean {
    if (relativePath === null) {
        return true
    }

    const path = relativePath.replaceAll("\\", "/")
    if (path.endsWith(".lock")) {
        return false
    }

    return (
        path === "HEAD" ||
        path === "packed-refs" ||
        path === "logs/HEAD" ||
        path.startsWith("refs/") ||
        path.startsWith("logs/refs/") ||
        /^worktrees\/[^/]+\/(logs\/)?HEAD$/.test(path)
    )
}

/**
 * Calls `onChange` shortly after any ref in a repository may have moved, and on a slow timer as a safety net.
 * `onChange` should be cheap when nothing changed. Returns a function that stops watching.
 */
export function watchRepository(gitDirectory: string, onChange: () => void): () => void {
    let settleTimer: NodeJS.Timeout | undefined
    let watcher: FSWatcher | undefined

    function scheduleChange(): void {
        clearTimeout(settleTimer)
        settleTimer = setTimeout(onChange, SETTLE_MILLISECONDS)
    }

    try {
        watcher = watch(gitDirectory, { recursive: true }, (_eventType, fileName) => {
            if (isRefChange(fileName)) {
                scheduleChange()
            }
        })
        watcher.on("error", (error) => {
            console.warn(`Stopped watching ${gitDirectory}; relying on the timer. ${String(error)}`)
            watcher?.close()
        })
    } catch (error) {
        console.warn(`Could not watch ${gitDirectory}; relying on the timer. ${String(error)}`)
    }

    const recheckTimer = setInterval(onChange, RECHECK_MILLISECONDS)

    return () => {
        clearTimeout(settleTimer)
        clearInterval(recheckTimer)
        watcher?.close()
    }
}
