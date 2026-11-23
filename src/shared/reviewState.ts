import type { CommitSummary, FileChange, FileMark, ReadyReviewSnapshot } from "./review"

/**
 * - `reviewed`: this exact diff was marked.
 * - `changed`: the file was marked in this commit before, but its diff has changed since.
 * - `unreviewed`: never marked.
 */
export type FileReviewState = "reviewed" | "changed" | "unreviewed"

export type Progress = { reviewed: number; changed: number; total: number }

export type MarkIndex = {
    /** `path` + `diffKey` of every mark. */
    exact: Set<string>
    /** `path` + commit subject of every mark, to spot a file whose diff changed after it was marked. */
    bySubject: Set<string>
}

function exactKey(path: string, diffKey: string): string {
    return `${path}\u0000${diffKey}`
}

function subjectKey(path: string, commitSubject: string): string {
    return `${path}\u0000${commitSubject}`
}

export function buildMarkIndex(marks: readonly FileMark[]): MarkIndex {
    const index: MarkIndex = { exact: new Set(), bySubject: new Set() }

    for (const mark of marks) {
        index.exact.add(exactKey(mark.path, mark.diffKey))
        if (mark.commitSubject !== null) {
            index.bySubject.add(subjectKey(mark.path, mark.commitSubject))
        }
    }

    return index
}

/** The state of one file in one commit. */
export function fileReviewState(index: MarkIndex, file: FileChange, commitSubject: string): FileReviewState {
    if (index.exact.has(exactKey(file.path, file.diffKey))) {
        return "reviewed"
    }

    return index.bySubject.has(subjectKey(file.path, commitSubject)) ? "changed" : "unreviewed"
}

export function commitProgress(index: MarkIndex, commit: CommitSummary): Progress {
    return summarize(commit.files.map((file) => fileReviewState(index, file, commit.subject)))
}

/** Progress over every file of every commit: the number the rail shows for the whole review. */
export function reviewProgress(index: MarkIndex, snapshot: ReadyReviewSnapshot): Progress {
    return summarize(
        snapshot.commits.flatMap((commit) => commit.files.map((file) => fileReviewState(index, file, commit.subject))),
    )
}

function summarize(states: readonly FileReviewState[]): Progress {
    return {
        reviewed: states.filter((state) => state === "reviewed").length,
        changed: states.filter((state) => state === "changed").length,
        total: states.length,
    }
}
