import { describe, expect, it } from "vitest"

import { RESOLVED_WORDS, type Note, type NoteReply } from "../../../shared/note"

import { decisionOf, isReadyToSend, openThreadsOf, threadTag } from "./noteThreads"

function note(id: string, changes: Partial<Note> = {}): Note {
    return {
        id,
        commit: { changeKey: "one", subject: "one", sha: "one" },
        path: "dates.py",
        lines: null,
        kind: "note",
        body: "Use the helper.",
        exchanges: [],
        replies: [],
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

const pick: NoteReply = {
    author: "reader",
    body: "Keep both\nA test pins them.",
    createdAt: "2026-12-03T00:02:00.000Z",
    picked: 1,
}
const agentReply: NoteReply = { author: "agent", body: "Done.", createdAt: "2026-12-03T00:05:00.000Z" }
const resolution: NoteReply = {
    author: "reader",
    body: RESOLVED_WORDS,
    createdAt: "2026-12-03T00:06:00.000Z",
    resolved: true,
}

const ids = (notes: Note[]) => notes.map((each) => each.id)

describe("openThreadsOf", () => {
    it("lists each open note under where it stands, and leaves out asks and notes that were sent", () => {
        const groups = openThreadsOf([
            note("plain"),
            note("choice", { replies: [claudeReply("ready", true)] }),
            note("writing", { replies: [claudeReply("running")] }),
            note("lost", { replies: [claudeReply("failed")] }),
            note("picked", { replies: [claudeReply("ready", true), pick] }),
            note("sent", { sentAt: "2026-12-03T00:03:00.000Z" }),
            note("answered", { sentAt: "2026-12-03T00:03:00.000Z", replies: [agentReply] }),
            note("resolved", { replies: [claudeReply("ready"), resolution] }),
            note("accepted", { sentAt: "2026-12-03T00:03:00.000Z", replies: [agentReply, resolution] }),
            note("ask", { kind: "ask" }),
        ])

        expect(ids(groups.waiting)).toEqual(["choice", "answered"])
        expect(ids(groups.replying)).toEqual(["writing"])
        expect(ids(groups.failed)).toEqual(["lost"])
        expect(ids(groups.decided)).toEqual(["plain", "picked", "resolved"])
    })
})

describe("decisionOf", () => {
    it("is the option picked or the first line typed, and nothing for a note that stands as written", () => {
        const typed: NoteReply = { ...pick, body: "Leave it.\nThe test is enough.", picked: undefined }

        expect(decisionOf(note("picked", { replies: [claudeReply("ready", true), pick] }))).toBe("Keep both")
        expect(decisionOf(note("typed", { replies: [claudeReply("ready", true), typed] }))).toBe("Leave it.")
        expect(decisionOf(note("plain", { replies: [claudeReply("ready")] }))).toBeNull()
    })

    it("says that a thread is resolved, until something said after that opens it again", () => {
        const picked = [claudeReply("ready", true), pick]

        expect(decisionOf(note("resolved", { replies: [...picked, resolution] }))).toBe("Resolved")
        expect(decisionOf(note("reopened", { replies: [...picked, resolution, claudeReply("ready")] }))).toBe(
            "Keep both",
        )
    })
})

describe("threadTag", () => {
    it("says what is going on under a note, and nothing when all there is to say is whether it was sent", () => {
        expect(threadTag(note("writing", { replies: [claudeReply("running")] }))?.label).toBe("Claude is replying")
        expect(threadTag(note("lost", { replies: [claudeReply("failed")] }))?.label).toBe("no reply came")
        expect(threadTag(note("choice", { replies: [claudeReply("ready", true)] }))?.label).toBe("waits on you")
        expect(threadTag(note("answered", { replies: [agentReply] }))?.label).toBe("agent replied")
        expect(threadTag(note("plain"))).toBeNull()
    })
})

describe("isReadyToSend", () => {
    it("holds back a note with a choice to make or a reply on its way, and one that was sent already", () => {
        expect(isReadyToSend(note("plain"))).toBe(true)
        expect(isReadyToSend(note("picked", { replies: [claudeReply("ready", true), pick] }))).toBe(true)
        expect(isReadyToSend(note("lost", { replies: [claudeReply("failed")] }))).toBe(true)
        expect(isReadyToSend(note("resolved", { replies: [claudeReply("ready"), resolution] }))).toBe(true)
        expect(isReadyToSend(note("choice", { replies: [claudeReply("ready", true)] }))).toBe(false)
        expect(isReadyToSend(note("writing", { replies: [claudeReply("running")] }))).toBe(false)
        expect(isReadyToSend(note("sent", { sentAt: "2026-12-03T00:03:00.000Z" }))).toBe(false)
    })
})
