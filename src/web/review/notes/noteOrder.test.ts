import { describe, expect, it } from "vitest"

import type { Note } from "../../../shared/note"

import { orderNotes, type OrderedChapter } from "./noteOrder"

const chapters: OrderedChapter[] = [
    { changeKey: "one", files: [{ path: "dates.py" }] },
    // The pane's order, as a guide may set it: not the alphabet's.
    { changeKey: "two", files: [{ path: "views.py" }, { path: "serializers.py" }] },
]

function note(id: string, changeKey: string, path: string | null, start: number | null): Note {
    return {
        id,
        commit: { changeKey, subject: changeKey, sha: changeKey },
        path,
        lines: start === null ? null : { side: "additions", start, end: start, text: "" },
        kind: "note",
        body: "",
        exchanges: [],
        replies: [],
        isCommitRewritten: false,
        sentAt: null,
        createdAt: "2026-11-27T00:00:00.000Z",
    }
}

const ids = (notes: Note[]) => notes.map((each) => each.id)

describe("orderNotes", () => {
    it("goes by chapter, then the commit's own notes, then files in the pane's order, then lines", () => {
        const notes = [
            note("serializers 40", "two", "serializers.py", 40),
            note("views 90", "two", "views.py", 90),
            note("dates 5", "one", "dates.py", 5),
            note("views 12", "two", "views.py", 12),
            note("commit two", "two", null, null),
            note("views file", "two", "views.py", null),
        ]

        expect(ids(orderNotes(notes, chapters))).toEqual([
            "dates 5",
            "commit two",
            "views file",
            "views 12",
            "views 90",
            "serializers 40",
        ])
    })

    it("puts a file the commit no longer changes after its files, and keeps the order notes came in at one place", () => {
        const notes = [
            note("gone", "two", "removed.py", 1),
            note("first at 12", "two", "views.py", 12),
            note("second at 12", "two", "views.py", 12),
        ]

        expect(ids(orderNotes(notes, chapters))).toEqual(["first at 12", "second at 12", "gone"])
    })

    it("leaves out a note whose commit is not in the review", () => {
        expect(ids(orderNotes([note("elsewhere", "three", "dates.py", 1)], chapters))).toEqual([])
    })
})
