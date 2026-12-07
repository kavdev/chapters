import { threadState, type Note } from "./note"
import type { CommitSummary, UnpushedChapter } from "./review"

// The types inferred from the schemas, handed on so that code which validates nothing never imports zod.
export type {
    ChangeMode,
    ChangeRequest,
    ChangeState,
    ChangeStatus,
    PushedCommit,
    PushPlan,
    PushTarget,
} from "./change.schema"

/** What each way a fix can land is called, and what it means, as the reader is asked to choose. */
export const CHANGE_MODES = {
    fold: {
        label: "Into its chapter",
        detail: "Each fix goes into the commit its note is on. The branch is rewritten, and a push replaces it.",
    },
    commits: { label: "New commits", detail: "Each fix is a commit on top of the branch. Nothing is rewritten." },
} as const

/**
 * The ways a fix can land, in the order they are offered. The first is the one the settings start on, which
 * keeps a branch one commit a chapter; see `DEFAULT_SETTINGS`.
 */
export const CHANGE_MODE_NAMES = Object.keys(CHANGE_MODES) as (keyof typeof CHANGE_MODES)[]

/**
 * Whether Claude can be given a note to act on: one of the reader's own whose conversation is over for now. One
 * that Claude is still replying under, or that waits on a choice of the reader's, is not ready, and one that
 * was sent and has nothing new under it was acted on already.
 */
export function canBeActedOn(note: Note): boolean {
    const state = threadState(note)

    return state === "decided" || state === "failed"
}

/**
 * The chapters that differ between a branch and Claude's changes on it, by change key, with the files of each
 * that are not as the branch has them.
 *
 * A chapter is known by what it changes, so one that was only moved onto other commits is the same chapter and
 * is left out. A chapter that changes something else than any chapter of the branch did is `rewritten` when the
 * branch had one of the same subject, which a fix folded into it leaves, and `added` otherwise. A rewritten one
 * names the branch's commit it took the place of, so a file can be compared with what it was there.
 */
export function changedChapters(
    branch: readonly CommitSummary[],
    changed: readonly CommitSummary[],
): Record<string, UnpushedChapter> {
    const known = new Set(branch.map((commit) => commit.changeKey))
    const kept = new Set(changed.map((commit) => commit.changeKey))
    // The branch's chapters that are no longer there as they were. Each is the earlier form of one chapter at most.
    const earlier = branch.filter((commit) => !kept.has(commit.changeKey))

    const chapters: Record<string, UnpushedChapter> = {}
    for (const commit of changed) {
        if (known.has(commit.changeKey)) {
            continue
        }

        const position = earlier.findIndex((candidate) => candidate.subject === commit.subject)
        const [before] = position === -1 ? [] : earlier.splice(position, 1)
        if (!before) {
            chapters[commit.changeKey] = {
                kind: "added",
                paths: commit.files.map((file) => file.path),
                earlierSha: null,
            }
            continue
        }

        const diffKeys = new Map(before.files.map((file) => [file.path, file.diffKey]))
        chapters[commit.changeKey] = {
            kind: "rewritten",
            paths: commit.files.filter((file) => diffKeys.get(file.path) !== file.diffKey).map((file) => file.path),
            earlierSha: before.sha,
        }
    }

    return chapters
}
