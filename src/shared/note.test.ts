import { describe, expect, it } from "vitest"

import {
    chaptersNamedIn,
    composeNotesMessage,
    isWaitingToBeSent,
    noteLocation,
    noteSummary,
    type MessageChapter,
    type Note,
} from "./note"

const chapters: MessageChapter[] = [
    { number: 1, sha: "1111111aaaa", subject: "Moved the date helpers.", changeKey: "one" },
    { number: 2, sha: "2222222bbbb", subject: "Fixed the end date. ENG-1", changeKey: "two" },
]

function note(changes: Partial<Note>): Note {
    return {
        id: "note",
        commit: { changeKey: "two", subject: "Fixed the end date. ENG-1", sha: "2222222bbbb" },
        path: "jobs/serializers.py",
        lines: { side: "additions", start: 213, end: 213, text: '    end = attrs.get("end_date")' },
        body: "Use the serializer field name.",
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
    it("is the note's words on one line", () => {
        expect(noteSummary(note({ body: "Two\n  lines." }))).toBe("Two lines.")
    })
})

describe("isWaitingToBeSent", () => {
    const sent = { sentAt: "2026-11-23T07:00:00Z" }

    it("is true for a note that went nowhere yet", () => {
        expect(isWaitingToBeSent(note({}))).toBe(true)
        expect(isWaitingToBeSent(note(sent))).toBe(false)
    })
})

describe("composeNotesMessage", () => {
    it("puts each note under its chapter, with the place, the code and the words", () => {
        expect(composeNotesMessage("#12 Fixed dates", chapters, [note({})])).toBe(
            [
                "Review notes on #12 Fixed dates, from reading it commit by commit in Chapters.",
                "",
                "## Chapter 2: Fixed the end date. ENG-1 (`2222222`)",
                "",
                "- `jobs/serializers.py:213`",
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

    it("leaves out chapters without notes", () => {
        expect(composeNotesMessage("#12 Fixed dates", chapters, [note({})])).not.toContain("Chapter 1")
    })
})
