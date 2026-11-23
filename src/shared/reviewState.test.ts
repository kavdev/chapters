import { describe, expect, it } from "vitest"

import type { CommitSummary, FileChange, FileMark } from "./review"
import { buildMarkIndex, commitProgress, fileReviewState } from "./reviewState"

function file(path: string, diffKey: string): FileChange {
    return { path, previousPath: null, status: "modified", additions: 1, deletions: 0, isBinary: false, diffKey }
}

function mark(path: string, diffKey: string, commitSubject: string | null): FileMark {
    return { path, diffKey, commitSubject, commitSha: "a".repeat(40) }
}

function commit(subject: string, files: FileChange[]): CommitSummary {
    return {
        sha: "b".repeat(40),
        parentRevision: "c".repeat(40),
        subject,
        body: "",
        authorName: "Someone",
        authoredAt: "2026-11-22T00:00:00Z",
        isMerge: false,
        files,
        changeKey: "key",
    }
}

describe("fileReviewState", () => {
    const index = buildMarkIndex([mark("a.ts", "k1", "Added a.")])

    it("is reviewed when this exact diff was marked", () => {
        expect(fileReviewState(index, file("a.ts", "k1"), "Added a.")).toBe("reviewed")
    })

    it("stays reviewed under another commit subject, since the mark belongs to the diff", () => {
        expect(fileReviewState(index, file("a.ts", "k1"), "Added a, reworded.")).toBe("reviewed")
    })

    it("is changed when the file was marked in this commit but its diff is different now", () => {
        expect(fileReviewState(index, file("a.ts", "k2"), "Added a.")).toBe("changed")
    })

    it("is unreviewed when the same path was only marked in another commit", () => {
        expect(fileReviewState(index, file("a.ts", "k2"), "Changed a again.")).toBe("unreviewed")
    })

    it("ignores marks without a commit subject when looking for a changed file", () => {
        const withOldMark = buildMarkIndex([mark("a.ts", "k1", null)])

        expect(fileReviewState(withOldMark, file("a.ts", "k2"), "Added a.")).toBe("unreviewed")
    })
})

describe("commitProgress", () => {
    it("counts reviewed and changed files of a commit", () => {
        const index = buildMarkIndex([mark("a.ts", "k1", "Three files."), mark("b.ts", "old", "Three files.")])
        const progress = commitProgress(
            index,
            commit("Three files.", [file("a.ts", "k1"), file("b.ts", "new"), file("c.ts", "k3")]),
        )

        expect(progress).toEqual({ reviewed: 1, changed: 1, total: 3 })
    })
})
