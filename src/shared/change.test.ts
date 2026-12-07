import { describe, expect, it } from "vitest"

import { canBeActedOn, changedChapters } from "./change"
import type { Note, NoteReply } from "./note"
import type { CommitSummary, FileChange } from "./review"

function file(path: string, diffKey: string): FileChange {
    return { path, previousPath: null, status: "modified", additions: 1, deletions: 0, isBinary: false, diffKey }
}

function commit(subject: string, files: FileChange[]): CommitSummary {
    return {
        sha: `sha of ${subject} ${files.map((each) => each.diffKey).join(" ")}`,
        parentRevision: "parent",
        subject,
        body: "",
        authorName: "Someone",
        authoredAt: "2026-12-01T00:00:00Z",
        isMerge: false,
        files,
        changeKey: files.map((each) => `${each.path}:${each.diffKey}`).join(","),
    }
}

describe("changedChapters", () => {
    const moved = commit("Moved the date helpers.", [file("dates.py", "one")])
    const fixed = commit("Fixed the end date.", [file("serializers.py", "two"), file("tests.py", "three")])

    it("is empty for a branch that is as it was, whatever its commits are called now", () => {
        const rebased = [moved, fixed].map((each) => ({ ...each, sha: `${each.sha} again` }))

        expect(changedChapters([moved, fixed], rebased)).toEqual({})
    })

    it("says a commit on top was added, with all its files", () => {
        const added = commit("Named the constant.", [file("dates.py", "four"), file("settings.py", "five")])

        expect(changedChapters([moved, fixed], [moved, fixed, added])).toEqual({
            [added.changeKey]: { kind: "added", paths: ["dates.py", "settings.py"], earlierSha: null },
        })
    })

    it("says a chapter with a fix folded in was rewritten, with the files that are not as they were", () => {
        const refixed = commit("Fixed the end date.", [
            file("serializers.py", "two again"),
            file("tests.py", "three"),
            file("helpers.py", "six"),
        ])

        expect(changedChapters([moved, fixed], [moved, refixed])).toEqual({
            [refixed.changeKey]: { kind: "rewritten", paths: ["serializers.py", "helpers.py"], earlierSha: fixed.sha },
        })
    })

    it("takes each chapter of the branch as the earlier form of one chapter at most", () => {
        const first = commit("Fixed the end date.", [file("serializers.py", "seven")])
        const second = commit("Fixed the end date.", [file("serializers.py", "eight")])

        expect(changedChapters([moved, fixed], [moved, first, second])).toEqual({
            [first.changeKey]: { kind: "rewritten", paths: ["serializers.py"], earlierSha: fixed.sha },
            [second.changeKey]: { kind: "added", paths: ["serializers.py"], earlierSha: null },
        })
    })
})

describe("canBeActedOn", () => {
    const base: Note = {
        id: "note",
        commit: { changeKey: "two", subject: "Fixed the end date.", sha: "2222222bbbb" },
        path: null,
        lines: null,
        body: "Use a constant.",
        kind: "note",
        exchanges: [],
        replies: [],
        isCommitRewritten: false,
        sentAt: null,
        createdAt: "2026-12-01T10:00:00Z",
    }
    const run = {
        error: null,
        writtenBy: "Opus 5.5 · High",
        durationMs: null,
        costUsd: null,
        activity: null,
        filesRead: 0,
        lookups: 0,
    }
    const reply = (changes: Partial<NoteReply>): NoteReply => ({
        author: "claude",
        body: "",
        createdAt: "2026-12-01T10:01:00Z",
        ...changes,
    })
    const choice = {
        question: "Where?",
        options: [
            { label: "Here", detail: "" },
            { label: "There", detail: "" },
        ],
    }

    it("takes a note whose conversation is over for now, a reply that never came included", () => {
        const answered = reply({ body: "Will do.", run: { ...run, status: "ready" } })
        const lost = reply({ run: { ...run, status: "failed", error: "No." } })

        expect(canBeActedOn(base)).toBe(true)
        expect(canBeActedOn({ ...base, replies: [answered] })).toBe(true)
        expect(canBeActedOn({ ...base, replies: [lost] })).toBe(true)
    })

    it("leaves a note that waits on Claude or on the reader, one that was sent, and a question", () => {
        const writing = reply({ run: { ...run, status: "running" } })
        const asking = reply({ body: "Two ways.", run: { ...run, status: "ready" }, choice })

        expect(canBeActedOn({ ...base, replies: [writing] })).toBe(false)
        expect(canBeActedOn({ ...base, replies: [asking] })).toBe(false)
        expect(canBeActedOn({ ...base, sentAt: "2026-12-01T11:00:00Z" })).toBe(false)
        expect(canBeActedOn({ ...base, kind: "ask" })).toBe(false)
    })
})
