import { describe, expect, it } from "vitest"

import {
    canReopen,
    canResolve,
    chaptersNamedIn,
    composeNotesMessage,
    hasUnansweredReply,
    isResolved,
    isWaitingToBeSent,
    noteLocation,
    noteSummary,
    pickedOption,
    RESOLVED_WORDS,
    threadState,
    wasDoneByClaude,
    whyNotResolvable,
    wordsOfOption,
    type AskExchange,
    type MessageChapter,
    type Note,
    type NoteReply,
    type ReplyRun,
} from "./note"

const chapters: MessageChapter[] = [
    { number: 1, sha: "1111111aaaa", subject: "Moved the date helpers.", changeKey: "one" },
    { number: 2, sha: "2222222bbbb", subject: "Fixed the end date. ENG-1", changeKey: "two" },
]

const answeredExchange: AskExchange = {
    question: "Why midnight?",
    status: "ready",
    answer: "Because.",
    error: null,
    writtenBy: "Opus 5.5 · High",
    durationMs: 1,
    costUsd: 0,
    activity: null,
    filesRead: 0,
    lookups: 0,
}

function note(changes: Partial<Note>): Note {
    return {
        id: "note",
        commit: { changeKey: "two", subject: "Fixed the end date. ENG-1", sha: "2222222bbbb" },
        path: "jobs/serializers.py",
        lines: { side: "additions", start: 213, end: 213, text: '    end = attrs.get("end_date")' },
        kind: "note",
        body: "Use the serializer field name.",
        exchanges: [],
        replies: [],
        isCommitRewritten: false,
        sentAt: null,
        createdAt: "2026-11-23T06:00:00Z",
        ...changes,
    }
}

describe("noteLocation", () => {
    it("names one line, a range, a whole file, or nothing for the commit", () => {
        expect(noteLocation(note({}))).toBe("jobs/serializers.py:213")
        expect(noteLocation(note({ lines: { side: "additions", start: 220, end: 224, text: "" } }))).toBe(
            "jobs/serializers.py:220-224",
        )
        expect(noteLocation(note({ lines: null }))).toBe("jobs/serializers.py")
        expect(noteLocation(note({ path: null, lines: null }))).toBeNull()
    })
})

describe("noteSummary", () => {
    it("is the note's words on one line, or the first question of an ask", () => {
        expect(noteSummary(note({ body: "Two\n  lines." }))).toBe("Two lines.")

        const ask = note({ kind: "ask", body: "", exchanges: [answeredExchange] })
        expect(noteSummary(ask)).toBe("Why midnight?")
    })
})

describe("isWaitingToBeSent", () => {
    const agentReply = { author: "agent" as const, body: "Done.", createdAt: "2026-11-23T08:00:00Z" }
    const readerReply = { author: "reader" as const, body: "Not quite.", createdAt: "2026-11-23T09:00:00Z" }
    const sent = { sentAt: "2026-11-23T07:00:00Z" }

    it("is true for a note that went nowhere yet, and never for a question to Claude", () => {
        expect(isWaitingToBeSent(note({}))).toBe(true)
        expect(isWaitingToBeSent(note(sent))).toBe(false)
        expect(isWaitingToBeSent(note({ kind: "ask" }))).toBe(false)
    })

    it("is true again once the reader has replied under a sent note, until that is sent too", () => {
        expect(isWaitingToBeSent(note({ ...sent, replies: [agentReply] }))).toBe(false)
        expect(isWaitingToBeSent(note({ ...sent, replies: [agentReply, readerReply] }))).toBe(true)
        expect(isWaitingToBeSent(note({ sentAt: "2026-11-23T10:00:00Z", replies: [agentReply, readerReply] }))).toBe(
            false,
        )
    })

    it("knows a note whose last word is an agent's", () => {
        expect(hasUnansweredReply(note({ replies: [agentReply] }))).toBe(true)
        expect(hasUnansweredReply(note({ replies: [agentReply, readerReply] }))).toBe(false)
        expect(hasUnansweredReply(note({}))).toBe(false)
    })
})

describe("wasDoneByClaude", () => {
    const account = {
        author: "claude" as const,
        body: "Done in `a1b2c3d`.",
        createdAt: "2026-11-23T08:00:00.000Z",
        change: "changes",
    }

    it("is true for a note Claude changed the code for, which counts as sent from then", () => {
        expect(wasDoneByClaude(note({ sentAt: "2026-11-23T08:00:00.004Z", replies: [account] }))).toBe(true)
    })

    it("is false for a note Claude left undone, and for one that was copied for an agent", () => {
        expect(wasDoneByClaude(note({ replies: [account] }))).toBe(false)
        expect(wasDoneByClaude(note({ sentAt: "2026-11-23T07:00:00.000Z", replies: [account] }))).toBe(false)
        expect(wasDoneByClaude(note({ sentAt: "2026-11-23T09:00:00.000Z" }))).toBe(false)
    })
})

describe("threadState", () => {
    const run: ReplyRun = {
        status: "ready",
        error: null,
        writtenBy: "Opus 5.5 · High",
        durationMs: 1,
        costUsd: 0,
        activity: null,
        filesRead: 0,
        lookups: 0,
    }
    const claudeReply: NoteReply = { author: "claude", body: "Will do.", createdAt: "2026-11-23T06:01:00Z", run }
    const choice: NoteReply = {
        ...claudeReply,
        body: "Two places hold the check.",
        choice: {
            question: "Where should it live?",
            options: [
                { label: "A mixin", detail: "Both inherit it." },
                { label: "Keep both", detail: "A test pins them." },
            ],
        },
    }
    const pick: NoteReply = {
        author: "reader",
        body: "Keep both\nA test pins them.",
        createdAt: "2026-11-23T06:02:00Z",
        picked: 1,
    }
    const resolution: NoteReply = {
        author: "reader",
        body: RESOLVED_WORDS,
        createdAt: "2026-11-23T09:00:00Z",
        resolved: true,
    }

    it("follows Claude's reply from being written to waiting on the reader's choice", () => {
        const writing = { ...claudeReply, body: "", run: { ...run, status: "running" as const } }
        const lost = { ...claudeReply, body: "", run: { ...run, status: "failed" as const, error: "No." } }

        const fromAgent: NoteReply = { author: "agent", body: "Done.", createdAt: "2026-11-23T06:01:30Z" }

        expect(threadState(note({ replies: [writing] }))).toBe("replying")
        expect(threadState(note({ replies: [writing, fromAgent] }))).toBe("replying")
        expect(threadState(note({ replies: [lost] }))).toBe("failed")
        expect(threadState(note({ replies: [choice] }))).toBe("waiting")
        expect(hasUnansweredReply(note({ replies: [choice] }))).toBe(true)
    })

    it("is decided when nothing is asked of the reader, until the note is sent", () => {
        expect(threadState(note({}))).toBe("decided")
        expect(threadState(note({ replies: [claudeReply] }))).toBe("decided")
        expect(threadState(note({ replies: [choice, pick] }))).toBe("decided")
        expect(threadState(note({ replies: [choice, pick], sentAt: "2026-11-23T07:00:00Z" }))).toBe("sent")
    })

    it("waits on the reader when an agent has the last word, and is nothing for a question to Claude", () => {
        const agentReply: NoteReply = { author: "agent", body: "Done.", createdAt: "2026-11-23T08:00:00Z" }

        expect(threadState(note({ sentAt: "2026-11-23T07:00:00Z", replies: [agentReply] }))).toBe("waiting")
        expect(threadState(note({ kind: "ask" }))).toBeNull()
    })

    it("knows which option the reader picked under a choice", () => {
        expect(pickedOption([choice, pick], 0)).toBe(1)
        expect(pickedOption([choice], 0)).toBeNull()
        expect(pickedOption([choice, { ...pick, picked: undefined }], 0)).toBeNull()
        expect(pickedOption([claudeReply, pick], 0)).toBeNull()
        expect(wordsOfOption({ label: "Keep both ", detail: " A test pins them." })).toBe(
            "Keep both\nA test pins them.",
        )
    })

    it("carries Claude's reply, its choice and the reader's decision in the message", () => {
        const writing = { ...claudeReply, body: "", run: { ...run, status: "running" as const } }
        const message = composeNotesMessage("#12 Fixed dates", chapters, [note({ replies: [choice, pick, writing] })])

        expect(message).toContain(
            [
                "  Claude replied in the page:",
                "  > Two places hold the check.",
                "  >",
                "  > Where should it live?",
                "  > 1. A mixin: Both inherit it.",
                "  > 2. Keep both: A test pins them.",
                "",
                "  My decision (option 2):",
                "  Keep both",
                "  A test pins them.",
            ].join("\n"),
        )
        expect(message.endsWith("A test pins them.")).toBe(true)
    })

    it("stays decided once the reader resolves the thread, and is settled when an agent's reply is resolved", () => {
        const agentReply: NoteReply = { author: "agent", body: "Done.", createdAt: "2026-11-23T08:00:00Z" }
        const resolved = note({ replies: [claudeReply, resolution] })
        const accepted = note({ sentAt: "2026-11-23T07:00:00Z", replies: [agentReply, resolution] })

        expect(isResolved(resolved)).toBe(true)
        expect(threadState(resolved)).toBe("decided")
        expect(threadState(accepted)).toBe("sent")
        expect(isWaitingToBeSent(accepted)).toBe(false)
        // Anything said after the resolution opens the thread again.
        expect(isResolved(note({ replies: [claudeReply, resolution, agentReply] }))).toBe(false)
    })

    it("resolves a thread only when something was said in it and nothing in it is still open", () => {
        const writing = { ...claudeReply, body: "", run: { ...run, status: "running" as const } }
        const lost = { ...claudeReply, body: "", run: { ...run, status: "failed" as const, error: "No." } }

        expect(whyNotResolvable([claudeReply])).toBeNull()
        expect(whyNotResolvable([choice, pick])).toBeNull()
        expect(whyNotResolvable([claudeReply, lost])).toBeNull()
        expect(whyNotResolvable([])).toBe("Nothing was said under this note yet.")
        expect(whyNotResolvable([lost])).toBe("Nothing was said under this note yet.")
        expect(whyNotResolvable([claudeReply, writing])).toBe("Claude is still replying under this note.")
        expect(whyNotResolvable([choice])).toContain("Claude put a choice under this note that is not made.")
        expect(whyNotResolvable([claudeReply, resolution])).toBe("The thread under this note is resolved already.")
    })

    it("offers Resolve on an open thread, and Reopen until the resolution has gone to an agent", () => {
        expect(canResolve(note({ replies: [claudeReply] }))).toBe(true)
        expect(canResolve(note({ replies: [claudeReply], sentAt: "2026-11-23T07:00:00Z" }))).toBe(false)
        expect(canResolve(note({ kind: "ask" }))).toBe(false)

        expect(canReopen(note({ replies: [claudeReply, resolution] }))).toBe(true)
        expect(canReopen(note({ replies: [claudeReply, resolution], sentAt: "2026-11-23T10:00:00Z" }))).toBe(false)
        expect(canReopen(note({ replies: [claudeReply] }))).toBe(false)
    })

    it("carries a resolution in the message as the reader's decision", () => {
        const message = composeNotesMessage("#12 Fixed dates", chapters, [
            note({ replies: [claudeReply, resolution] }),
        ])

        expect(message.endsWith(`  My decision:\n  ${RESOLVED_WORDS}`)).toBe(true)
    })
})

describe("composeNotesMessage", () => {
    it("puts each note under its chapter, with the place, the code and the words", () => {
        expect(composeNotesMessage("#12 Fixed dates", chapters, [note({})])).toBe(
            [
                "Review notes on #12 Fixed dates, from reading it commit by commit in Chapters.",
                "",
                "To answer a note where I will read it, under the note in the diff, pipe your answer to `chapters note reply <id>`. The id follows each note in brackets.",
                "",
                "## Chapter 2: Fixed the end date. ENG-1 (`2222222`)",
                "",
                "- `jobs/serializers.py:213` [note note]",
                "  ```",
                '      end = attrs.get("end_date")',
                "  ```",
                "",
                "  Use the serializer field name.",
            ].join("\n"),
        )
    })

    it("lists a chapter the reader's words name when it has no notes of its own", () => {
        const fold = note({ lines: null, body: "Fold this into chapter 1, only it uses the helper." })
        const message = composeNotesMessage("#12 Fixed dates", chapters, [fold])

        expect(message).toContain(
            "Other chapters these notes name:\n- chapter 1 (`1111111` Moved the date helpers.)\n\n## Chapter 2",
        )
        expect(chaptersNamedIn([note({ body: "See chapter 2." })], chapters)).toEqual([])
        expect(chaptersNamedIn([note({ body: "Chapters 1 and 2 overlap." })], chapters)).toEqual([chapters[0]])
    })

    it("carries what was replied under a note, and whose words each reply is", () => {
        const answered = note({
            sentAt: "2026-11-23T07:00:00Z",
            replies: [
                {
                    author: "agent",
                    body: "It is the model's name.\nRenamed in chapter 3.",
                    createdAt: "2026-11-23T08:00:00Z",
                },
                { author: "reader", body: "Then rename it here too.", createdAt: "2026-11-23T09:00:00Z" },
            ],
        })

        expect(composeNotesMessage("#12 Fixed dates", chapters, [answered])).toContain(
            [
                "  Use the serializer field name.",
                "",
                "  An agent replied:",
                "  > It is the model's name.",
                "  > Renamed in chapter 3.",
                "",
                "  My reply:",
                "  Then rename it here too.",
            ].join("\n"),
        )
    })

    it("gives a question to Claude no id, since it takes no reply", () => {
        const ask = note({ kind: "ask", body: "", exchanges: [answeredExchange] })
        const message = composeNotesMessage("#12 Fixed dates", chapters, [ask])

        expect(message).toContain("- `jobs/serializers.py:213`\n")
        expect(message).not.toContain("chapters note reply")
        expect(message).toContain("  Question: Why midnight?\n\n  Answer (Opus 5.5 · High):\n  Because.")
    })

    it("leaves out chapters without notes", () => {
        expect(composeNotesMessage("#12 Fixed dates", chapters, [note({})])).not.toContain("Chapter 1")
    })
})
