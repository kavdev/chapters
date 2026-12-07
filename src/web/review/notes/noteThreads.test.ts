import { describe, expect, it } from "vitest"

import { RESOLVED_WORDS, type Note, type NoteReply } from "../../../shared/note"

import { isReadyToSend, threadTag } from "./noteThreads"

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
