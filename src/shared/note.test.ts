import { describe, expect, it } from "vitest"

import { noteSummary, type Note } from "./note"

function note(changes: Partial<Note>): Note {
    return {
        id: "note",
        commit: { changeKey: "two", subject: "Fixed the end date. ENG-1", sha: "2222222bbbb" },
        path: "jobs/serializers.py",
        lines: { side: "additions", start: 213, end: 213, text: '    end = attrs.get("end_date")' },
        body: "Use the serializer field name.",
        isCommitRewritten: false,
        createdAt: "2026-11-23T06:00:00Z",
        ...changes,
    }
}

describe("noteSummary", () => {
    it("is the note's words on one line", () => {
        expect(noteSummary(note({ body: "Two\n  lines." }))).toBe("Two lines.")
    })
})
