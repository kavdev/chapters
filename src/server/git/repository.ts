import { realpath } from "node:fs/promises"
import { resolve } from "node:path"

import { runGit, runGitInCheckout, runGitWithInput } from "./run"

export type Repository = {
    /** The checkout the review was opened from. */
    checkoutPath: string
    /**
     * The shared git directory. Every worktree of a repository reports the same one, so it identifies the
     * repository, is where git commands run, and is the directory to watch for ref changes.
     */
    gitDirectory: string
}

/** Finds the repository that contains a directory. Throws when the directory is not in a git checkout. */
export async function resolveRepository(directory: string): Promise<Repository> {
    const output = await runGitInCheckout(directory, ["rev-parse", "--show-toplevel", "--git-common-dir"])
    const [topLevel, commonDirectory] = output.trim().split("\n")
    if (!topLevel || !commonDirectory) {
        throw new Error(`Could not read the repository at ${directory}`)
    }

    return {
        checkoutPath: topLevel,
        // Git prints the common directory relative to where it ran, unless it is outside the checkout.
        gitDirectory: await realpath(resolve(directory, commonDirectory)),
    }
}

/** The SHA a revision points at, or null when the revision does not exist. */
export async function resolveRevision(gitDirectory: string, revision: string): Promise<string | null> {
    try {
        const output = await runGit(gitDirectory, ["rev-parse", "--verify", "--quiet", `${revision}^{commit}`])

        return output.trim() || null
    } catch {
        return null
    }
}

/**
 * The SHA each of some revisions points at, or null for one that does not exist, read with one git process for
 * all of them. It answers as `resolveRevision` does for each.
 */
export async function resolveRevisions(
    gitDirectory: string,
    revisions: readonly string[],
): Promise<(string | null)[]> {
    if (revisions.length === 0) {
        return []
    }

    const asked = revisions.map((revision) => `${revision}^{commit}`).join("\n")
    const output = await runGitWithInput(gitDirectory, ["cat-file", "--batch-check=%(objectname)"], `${asked}\n`)
    const answers = output.split("\n")

    // One line for each revision, in order: the commit's SHA, or the revision with a word for why there is none.
    return revisions.map((_revision, position) => {
        const answer = answers[position] ?? ""

        return /^[0-9a-f]{40,64}$/.test(answer) ? answer : null
    })
}

/** The branch a checkout is on as a full ref name, or null when its HEAD is detached. */
export async function currentBranchRef(checkoutPath: string): Promise<string | null> {
    try {
        const output = await runGitInCheckout(checkoutPath, ["symbolic-ref", "--quiet", "HEAD"])

        return output.trim() || null
    } catch {
        return null
    }
}

/** The remote's default branch as a remote-tracking ref, such as `refs/remotes/origin/main`, or null. */
export async function defaultBaseRef(gitDirectory: string): Promise<string | null> {
    try {
        const output = await runGit(gitDirectory, ["symbolic-ref", "--quiet", "refs/remotes/origin/HEAD"])

        return output.trim() || null
    } catch {
        return null
    }
}

const emptyTreeByRepository = new Map<string, Promise<string>>()

/** The id of the empty tree, which a root commit is compared with. It differs between SHA-1 and SHA-256 repos. */
export function emptyTree(gitDirectory: string): Promise<string> {
    let pending = emptyTreeByRepository.get(gitDirectory)
    if (!pending) {
        pending = runGit(gitDirectory, ["hash-object", "-t", "tree", "/dev/null"]).then((output) => output.trim())
        emptyTreeByRepository.set(gitDirectory, pending)
    }

    return pending
}
