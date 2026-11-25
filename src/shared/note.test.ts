import { describe, expect, it } from "vitest"

import {
    chaptersNamedIn,
    composeNotesMessage,
    hasUnansweredReply,
    isWaitingToBeSent,
    noteLocation,
    noteSummary,
    type AskExchange,
    type MessageChapter,
    type Note,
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
