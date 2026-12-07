import { describe, expect, it } from "vitest"

import type { ChangeState, PushPlan } from "../../../shared/change"
import type { Note, NoteReply } from "../../../shared/note"

import { actionableNotes, pushLabel, whyNotPushable, whyNotStartable } from "./changes"

function note(id: string, replies: NoteReply[] = [], changes: Partial<Note> = {}): Note {
    return {
        id,
        commit: { changeKey: "one", subject: "one", sha: "one" },
        path: "dates.py",
        lines: null,
        kind: "note",
        body: "Use the helper.",
        exchanges: [],
        replies,
        isCommitRewritten: false,
        sentAt: null,
        createdAt: "2026-12-03T00:00:00.000Z",
        ...changes,
    }
}

function claudeReply(status: "running" | "ready" | "failed", withChoice = false): NoteReply {
    return {
        author: "claude",
        body: status === "ready" ? "Two places hold the check." : "",
        createdAt: "2026-12-03T00:01:00.000Z",
        run: {
            status,
            error: status === "failed" ? "It took too long." : null,
            writtenBy: "Opus 5.5 · High",
            durationMs: null,
            costUsd: null,
            activity: null,
            filesRead: 0,
            lookups: 0,
        },
        ...(withChoice && {
            choice: {
                question: "Where should it live?",
                options: [
                    { label: "A mixin", detail: "Both inherit it." },
                    { label: "Keep both", detail: "A test pins them." },
                ],
            },
        }),
    }
}

function changes(status: ChangeState["status"]): ChangeState {
    return {
        id: "changes",
        status,
        mode: "commits",
        writtenBy: "Opus 5.5 · High",
        activity: null,
        startedAt: "2026-12-03T00:10:00.000Z",
        durationMs: null,
        costUsd: null,
        error: null,
        summary: null,
        noteCount: 1,
        startSha: "start",
        resultSha: null,
    }
}

const decided = note("decided")
const unanswered = note("unanswered", [claudeReply("failed")])
const undecided = note("undecided", [claudeReply("ready", true)])
const beingAnswered = note("being answered", [claudeReply("running")])
const sent = note("sent", [], { sentAt: "2026-12-03T00:05:00.000Z" })

describe("actionableNotes", () => {
    it("keeps the notes whose conversation is over for now, and leaves the ones that went already", () => {
        const kept = actionableNotes([decided, undecided, unanswered, beingAnswered, sent])

        expect(kept.map((each) => each.id)).toEqual(["decided", "unanswered"])
    })
})

describe("whyNotStartable", () => {
    it("lets the changes be made once nothing waits on anyone", () => {
        expect(whyNotStartable([decided, unanswered, sent], null)).toBeNull()
        expect(whyNotStartable([decided], changes("ready"))).toBeNull()
        expect(whyNotStartable([decided], changes("failed"))).toBeNull()
    })

    it("holds them back for a thread that waits on the reader, then for one Claude is replying under", () => {
        expect(whyNotStartable([decided, undecided, beingAnswered], null)).toBe("1 thread still waits on you.")
        expect(whyNotStartable([undecided, undecided], null)).toBe("2 threads still wait on you.")
        expect(whyNotStartable([decided, beingAnswered], null)).toBe("Claude is still replying under a note.")
    })

    it("has nothing to make without a note to act on", () => {
        expect(whyNotStartable([sent], null)).toBe("No note waits to be acted on.")
    })

    it("waits for a run that is going, and for a push the branch has yet to show", () => {
        expect(whyNotStartable([decided], changes("running"))).toBe("Claude is making the changes.")
        expect(whyNotStartable([decided], changes("pushed"))).toMatch(/^The changes were pushed/)
    })
})

describe("what a push does", () => {
    const plan: PushPlan = {
        headSha: "head",
        target: { kind: "pullRequest", repository: "acme/shop", branch: "end-date" },
        commits: [
            { sha: "one", subject: "Fixed the end date." },
            { sha: "two", subject: "Named the constant." },
        ],
        replaced: [],
        hasBranchMoved: false,
        uncommittedPaths: [],
    }
    const rewrite = { ...plan, replaced: [{ sha: "zero", subject: "Fixed the end date." }] }

    it("counts the commits it adds, or the ones it replaces", () => {
        expect(pushLabel(plan)).toBe("Push 2 commits")
        expect(pushLabel(rewrite)).toBe("Push and replace 1 commit")
    })

    it("goes ahead on a branch that is where the changes started", () => {
        expect(whyNotPushable(plan)).toBeNull()
        expect(whyNotPushable(rewrite)).toBeNull()
    })

    it("is held back by a branch that has moved, and by a review with nowhere to put the changes", () => {
        const local: PushPlan = {
            ...plan,
            hasBranchMoved: true,
            target: { kind: "branch", branch: "end-date", command: "git -C /repo merge --ff-only head" },
        }
        const nowhere: PushPlan = { ...plan, target: { kind: "none", reason: "The pull request is merged." } }

        expect(whyNotPushable({ ...plan, hasBranchMoved: true })).toMatch(/^The branch has moved on GitHub/)
        expect(whyNotPushable(local)).toMatch(/would drop what it has gained/)
        expect(whyNotPushable(nowhere)).toBe("The pull request is merged.")
    })
})
