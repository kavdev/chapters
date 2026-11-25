import { createHash } from "node:crypto"

import type { CommitSummary, FileChange } from "../../shared/review"

import { mapWithLimit } from "../concurrency"

import { describeFileChanges, parseNameStatus, pathOfSection, splitPatchByFile } from "./patch"
import { emptyTree } from "./repository"
import { runGit } from "./run"

/** The difference between two revisions: the patch text the page renders, and a summary of each file in it. */
export type ChangeSet = {
    patch: string
    files: FileChange[]
}

const DIFF_OPTIONS = ["--no-color", "--no-ext-diff", "--find-renames", "--full-index"]

/** A commit never changes, so the change set between two SHAs is cached for as long as the server runs. */
const MAX_CACHED_CHANGE_SETS = 400
const changeSetCache = new Map<string, Promise<ChangeSet>>()

/** Reads the change from one revision to another. Both must be SHAs (or the empty tree) so the cache stays valid. */
export function readChangeSet(gitDirectory: string, fromRevision: string, toRevision: string): Promise<ChangeSet> {
    const cacheKey = `${gitDirectory}\0${fromRevision}\0${toRevision}`
    const cached = changeSetCache.get(cacheKey)
    if (cached) {
        // Re-insert so the map's order tracks recent use.
        changeSetCache.delete(cacheKey)
        changeSetCache.set(cacheKey, cached)

        return cached
    }

    const pending = loadChangeSet(gitDirectory, fromRevision, toRevision)
    changeSetCache.set(cacheKey, pending)
    pending.catch(() => changeSetCache.delete(cacheKey))

    if (changeSetCache.size > MAX_CACHED_CHANGE_SETS) {
        const oldestKey = changeSetCache.keys().next().value
        if (oldestKey !== undefined) {
            changeSetCache.delete(oldestKey)
        }
    }

    return pending
}

async function loadChangeSet(gitDirectory: string, fromRevision: string, toRevision: string): Promise<ChangeSet> {
    const [nameStatus, patch] = await Promise.all([
        runGit(gitDirectory, ["diff", ...DIFF_OPTIONS, "--name-status", "-z", fromRevision, toRevision]),
        runGit(gitDirectory, ["diff", ...DIFF_OPTIONS, "--patch", fromRevision, toRevision]),
    ])

    return { patch, files: describeFileChanges(parseNameStatus(nameStatus), patch) }
}

/** Each commit costs two git processes, so a long range is read a few commits at a time. */
const MAX_PARALLEL_DIFFS = 8

const FIELD_SEPARATOR = "\x1f"
const RECORD_SEPARATOR = "\x1e"
const LOG_FORMAT = ["%H", "%P", "%an", "%aI", "%s", "%b"].join(FIELD_SEPARATOR) + RECORD_SEPARATOR

/**
 * Reads the commits from the merge base to the head, oldest first, along the head's first parents. Each commit is
 * compared with its first parent, so a merge commit shows everything it brought in.
 */
export async function readCommits(
    gitDirectory: string,
    mergeBaseSha: string,
    headSha: string,
): Promise<CommitSummary[]> {
    const rootRevision = await emptyTree(gitDirectory)
    const log = await runGit(gitDirectory, [
        "log",
        "--first-parent",
        "--reverse",
        `--format=${LOG_FORMAT}`,
        // A review from the root has the empty tree as its start, which is not a commit a range can begin at.
        mergeBaseSha === rootRevision ? headSha : `${mergeBaseSha}..${headSha}`,
    ])

    const records = log
        .split(RECORD_SEPARATOR)
        .map((record) => record.replace(/^\n/, ""))
        .filter((record) => record.length > 0)

    return mapWithLimit(records, MAX_PARALLEL_DIFFS, async (record) => {
        const [sha = "", parents = "", authorName = "", authoredAt = "", subject = "", body = ""] =
            record.split(FIELD_SEPARATOR)
        const parentShas = parents.split(" ").filter((parent) => parent.length > 0)
        const parentRevision = parentShas[0] ?? rootRevision
        const changeSet = await readChangeSet(gitDirectory, parentRevision, sha)

        return {
            sha,
            parentRevision,
            subject,
            body: body.trim(),
            authorName,
            authoredAt,
            isMerge: parentShas.length > 1,
            files: changeSet.files,
            changeKey: changeKeyOf(changeSet.files),
        }
    })
}

function changeKeyOf(files: readonly FileChange[]): string {
    const hash = createHash("sha256")
    for (const file of files) {
        hash.update(`${file.path}\0${file.diffKey}\n`)
    }

    return hash.digest("hex").slice(0, 24)
}

/** A file's text at a revision, or null when it does not exist there (an added or deleted file's other side). */
export async function readFileAtRevision(
    gitDirectory: string,
    revision: string,
    path: string,
): Promise<string | null> {
    try {
        return await runGit(gitDirectory, ["show", `${revision}:${path}`])
    } catch {
        return null
    }
}

/**
 * The patch of one file between two revisions. The file is named by every path it has had in the range, so a
 * rename inside the range is still shown as one file.
 */
export function readFilePatch(
    gitDirectory: string,
    fromRevision: string,
    toRevision: string,
    paths: readonly string[],
): Promise<string> {
    return runGit(gitDirectory, ["diff", ...DIFF_OPTIONS, "--patch", fromRevision, toRevision, "--", ...paths])
}

/** The most paths named in one git command, which keeps its arguments far below what the system allows. */
const MAX_PATHS_AT_ONCE = 400

/**
 * The patch of each of some files between two revisions, by its path, read with one git process for all of them
 * and not one for each. Every file is compared by itself, with no renames looked for among them, which is what
 * `readFilePatch` gives for one path. A file the two revisions have alike has no entry.
 *
 * `isComplete` is false when a section could not be told to a path. The caller then reads what is missing one by
 * one.
 */
export async function readFilePatches(
    gitDirectory: string,
    fromRevision: string,
    toRevision: string,
    paths: readonly string[],
): Promise<{ byPath: Map<string, string>; isComplete: boolean }> {
    const byPath = new Map<string, string>()
    let isComplete = true
    const options = DIFF_OPTIONS.filter((option) => option !== "--find-renames")

    for (let start = 0; start < paths.length; start += MAX_PATHS_AT_ONCE) {
        const batch = paths.slice(start, start + MAX_PATHS_AT_ONCE)
        const patch = await runGit(gitDirectory, [
            "diff",
            ...options,
            "--no-renames",
            "--patch",
            fromRevision,
            toRevision,
            "--",
            ...batch,
        ])
        for (const section of splitPatchByFile(patch)) {
            const sectionPath = pathOfSection(section)
            if (sectionPath === null) {
                isComplete = false
            } else {
                byPath.set(sectionPath, section)
            }
        }
    }

    return { byPath, isComplete }
}
