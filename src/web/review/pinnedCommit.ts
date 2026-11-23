import type { ChangeSelection, CommitSummary, FileChange, ReadyReviewSnapshot, ViewState } from "../../shared/review"
import { commitProgress, type MarkIndex } from "../../shared/reviewState"

/**
 * The commit on screen, held as a copy of what it was when it was opened.
 *
 * The rail always shows the review as it is now. The diff does not: if a commit is rewritten while it is being
 * read, the text stays put and the page offers an update instead. Keeping the commit itself, not just its SHA,
 * is what lets the page keep drawing it after the snapshot no longer contains it.
 */
export type PinnedCommit = { commit: CommitSummary; position: number }

export function pinCommit(snapshot: ReadyReviewSnapshot, sha: string): PinnedCommit | null {
    const position = snapshot.commits.findIndex((commit) => commit.sha === sha)
    const commit = snapshot.commits[position]

    return commit ? { commit, position } : null
}

/** Whether the pinned commit still exists, unchanged, in the latest snapshot. */
export function isCurrent(pinned: PinnedCommit, snapshot: ReadyReviewSnapshot): boolean {
    return snapshot.commits.some((commit) => commit.sha === pinned.commit.sha)
}

/**
 * What a pinned commit became in a newer snapshot: the commit with the same subject, or failing that the commit
 * now at the same position. Null when the review has no commits left.
 */
export function successorOf(pinned: PinnedCommit, snapshot: ReadyReviewSnapshot): PinnedCommit | null {
    const sameSubject = snapshot.commits.find((commit) => commit.subject === pinned.commit.subject)
    const samePosition = snapshot.commits[Math.min(pinned.position, snapshot.commits.length - 1)]
    const successor = sameSubject ?? samePosition

    return successor ? pinCommit(snapshot, successor.sha) : null
}

/**
 * Where a review opens: the commit it was last left on, found again by subject if a rebase changed its SHA.
 * A review opened for the first time starts at the first commit that still has something to review. Null when
 * the review has no commits.
 */
export function initialPinnedCommit(
    snapshot: ReadyReviewSnapshot,
    viewState: ViewState,
    markIndex: MarkIndex,
): PinnedCommit | null {
    const remembered = viewState.selection
    const sameCommit =
        remembered &&
        (snapshot.commits.find((commit) => commit.sha === remembered.sha) ??
            snapshot.commits.find((commit) => commit.subject === remembered.subject))

    const firstUnfinished = snapshot.commits.find((commit) => {
        const progress = commitProgress(markIndex, commit)

        return progress.reviewed < progress.total
    })
    const start = sameCommit ?? firstUnfinished ?? snapshot.commits[0]

    return start ? pinCommit(snapshot, start.sha) : null
}

export function toSelection(pinned: PinnedCommit): ChangeSelection {
    return { kind: "commit", sha: pinned.commit.sha }
}

export function toRememberedSelection(pinned: PinnedCommit): ViewState["selection"] {
    return { sha: pinned.commit.sha, subject: pinned.commit.subject }
}

/**
 * Identifies one file's fold state. It includes the diff key, so a fold set by hand applies to that version of
 * the diff and a changed file falls back to the defaults.
 */
export function foldKey(file: FileChange): string {
    return `${file.path}\u0000${file.diffKey}`
}
