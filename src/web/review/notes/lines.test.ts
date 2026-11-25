import { hydratePartialDiff, parsePatchFiles, type FileDiffMetadata } from "@pierre/diffs"
import { describe, expect, it } from "vitest"

import type { NoteLines } from "../../../shared/note"

import {
    asNewLines,
    commentLines,
    isUnchangedOldSide,
    firstLine,
    lineAcross,
    placeLines,
    rowsOf,
    stepLine,
    textOfLines,
} from "./lines"

const PATCH = `diff --git a/dates.py b/dates.py
index 1111111..2222222 100644
--- a/dates.py
+++ b/dates.py
@@ -10,5 +10,6 @@ def validate(attrs):
     end = attrs.get("end")
-    attrs["end"] = to_utc(end)
+    zone = company.timezone
+    attrs["end"] = to_company_midnight(end, zone)
     return attrs
 
 def other():
`

function parse(patch: string): FileDiffMetadata {
    const diff = parsePatchFiles(patch)[0]?.files[0]
    if (!diff) {
        throw new Error("The patch did not parse.")
    }

    return diff
}

describe("textOfLines", () => {
    const diff = parse(PATCH)

    it("reads lines by their number on the side asked for", () => {
        expect(textOfLines(diff, "additions", 11, 12)).toBe(
            '    zone = company.timezone\n    attrs["end"] = to_company_midnight(end, zone)',
        )
        expect(textOfLines(diff, "deletions", 11, 11)).toBe('    attrs["end"] = to_utc(end)')
    })

    it("is null for a line the patch doesn't hold", () => {
        expect(textOfLines(diff, "additions", 400, 400)).toBeNull()
    })
})

describe("placeLines", () => {
    const diff = parse(PATCH)
    const written: NoteLines = { side: "additions", start: 11, end: 11, text: "    zone = company.timezone" }

    it("keeps lines whose text is unchanged where they are", () => {
        expect(placeLines(diff, written)).toEqual({ start: 11, end: 11 })
    })

    it("finds lines that moved, by their text", () => {
        expect(placeLines(diff, { ...written, start: 40, end: 40 })).toEqual({ start: 11, end: 11 })
    })

    it("finds moved lines whose first line is also somewhere else in the diff", () => {
        const twice = parse(`diff --git a/list.py b/list.py
index 1111111..2222222 100644
--- a/list.py
+++ b/list.py
@@ -1,4 +1,6 @@
 start()
+    item = next()
+    skip(item)
 middle()
+    item = next()
+    keep(item)
 end()
`)
        const lines: NoteLines = { side: "additions", start: 20, end: 21, text: "    item = next()\n    keep(item)" }

        expect(placeLines(twice, lines)).toEqual({ start: 5, end: 6 })
    })

    it("is null when the text is gone", () => {
        expect(placeLines(diff, { ...written, text: "    zone = user.timezone" })).toBeNull()
    })

    it("does not look for an empty line elsewhere, since every empty line is alike", () => {
        expect(placeLines(diff, { side: "additions", start: 14, end: 14, text: "" })).toEqual({ start: 14, end: 14 })
        expect(placeLines(diff, { side: "additions", start: 40, end: 40, text: "" })).toBeNull()
    })
})

describe("moving over the lines of a diff", () => {
    const diff = parse(PATCH)

    it("lays the lines out in rows of two columns, a change's removed and added lines side by side", () => {
        expect(rowsOf(diff)).toEqual([
            { deletions: 10, additions: 10, isUnchanged: true },
            { deletions: 11, additions: 11, isUnchanged: false },
            { deletions: null, additions: 12, isUnchanged: false },
            { deletions: 12, additions: 13, isUnchanged: true },
            { deletions: 13, additions: 14, isUnchanged: true },
            { deletions: 14, additions: 15, isUnchanged: true },
        ])
    })

    it("starts at the first line", () => {
        expect(firstLine(diff, true)).toEqual({ side: "additions", line: 10 })
        expect(firstLine(diff, false)).toEqual({ side: "additions", line: 10 })
    })

    it("stays in its column in two columns, and passes over a row with nothing there", () => {
        expect(stepLine(diff, true, { side: "additions", line: 11 }, 1)).toEqual({ side: "additions", line: 12 })
        expect(stepLine(diff, true, { side: "deletions", line: 11 }, 1)).toEqual({ side: "deletions", line: 12 })
        expect(stepLine(diff, true, { side: "deletions", line: 12 }, -1)).toEqual({ side: "deletions", line: 11 })
    })

    it("follows the lines as listed in one column: removed before added, an unchanged line once", () => {
        expect(stepLine(diff, false, { side: "additions", line: 10 }, 1)).toEqual({ side: "deletions", line: 11 })
        expect(stepLine(diff, false, { side: "deletions", line: 11 }, 1)).toEqual({ side: "additions", line: 11 })
        expect(stepLine(diff, false, { side: "additions", line: 12 }, 1)).toEqual({ side: "additions", line: 13 })
        // An unchanged line picked by its old number, as the left column of two gives it.
        expect(stepLine(diff, false, { side: "deletions", line: 12 }, 1)).toEqual({ side: "additions", line: 14 })
    })

    it("stops at either end, and leaves a line the diff does not hold where it is", () => {
        expect(stepLine(diff, true, { side: "additions", line: 15 }, 1)).toEqual({ side: "additions", line: 15 })
        expect(stepLine(diff, false, { side: "additions", line: 10 }, -1)).toEqual({ side: "additions", line: 10 })
        expect(stepLine(diff, true, { side: "additions", line: 400 }, 1)).toEqual({ side: "additions", line: 400 })
    })

    it("crosses to the other column of the same row, when the row has a line there", () => {
        expect(lineAcross(diff, { side: "additions", line: 11 }, "deletions")).toEqual({ side: "deletions", line: 11 })
        expect(lineAcross(diff, { side: "additions", line: 12 }, "deletions")).toBeNull()
        expect(lineAcross(diff, { side: "deletions", line: 12 }, "additions")).toEqual({ side: "additions", line: 13 })
    })
})

describe("unchanged lines outside the patch, once the whole files are loaded", () => {
    // Twenty lines on each side: the patch's lines 10 to 14 and 10 to 15, with nine before and five after.
    const before = Array.from({ length: 19 }, (_unused, index) => `old ${index + 1}`)
    const after = [...before.slice(0, 11), "added", ...before.slice(11)]
    const whole = hydratePartialDiff("clone", parse(PATCH), {
        oldFile: { name: "dates.py", contents: `${before.join("\n")}\n` },
        newFile: { name: "dates.py", contents: `${after.join("\n")}\n` },
    })

    it("knows the text of a line the patch does not hold", () => {
        expect(textOfLines(whole, "additions", 3, 4)).toBe("old 3\nold 4")
        expect(textOfLines(whole, "deletions", 19, 19)).toBe("old 19")
        expect(textOfLines(whole, "additions", 400, 400)).toBeNull()
    })

    it("moves a picked line over them, and passes over the ones that are folded away", () => {
        expect(stepLine(whole, true, { side: "additions", line: 3 }, 1)).toEqual({ side: "additions", line: 4 })
        expect(stepLine(whole, true, { side: "deletions", line: 14 }, 1)).toEqual({ side: "deletions", line: 15 })
        expect(stepLine(whole, false, { side: "additions", line: 15 }, 1)).toEqual({ side: "additions", line: 16 })

        const isShown = (line: { line: number }): boolean => line.line >= 8
        expect(stepLine(whole, true, { side: "additions", line: 8 }, -1, isShown)).toEqual({
            side: "additions",
            line: 8,
        })
        expect(firstLine(whole, true, isShown)).toEqual({ side: "additions", line: 8 })
        expect(firstLine(whole, false, isShown)).toEqual({ side: "additions", line: 8 })
    })

    it("keeps a note on unchanged lines of the left column under their new numbers", () => {
        expect(asNewLines(whole, { side: "deletions", start: 16, end: 17 })).toEqual({
            side: "additions",
            start: 17,
            end: 18,
        })
        // The line the commit removes stays one of the left column, and so does a range with it in.
        expect(asNewLines(whole, { side: "deletions", start: 11, end: 11 })).toEqual({
            side: "deletions",
            start: 11,
            end: 11,
        })
        expect(asNewLines(whole, { side: "deletions", start: 10, end: 12 })).toEqual({
            side: "deletions",
            start: 10,
            end: 12,
        })
    })

    it("tells an unchanged line of the left column from one the commit removes", () => {
        expect(isUnchangedOldSide(whole, { side: "deletions", start: 16, end: 17 })).toBe(true)
        expect(isUnchangedOldSide(whole, { side: "deletions", start: 11, end: 11 })).toBe(false)
        expect(isUnchangedOldSide(whole, { side: "additions", start: 16, end: 16 })).toBe(false)
    })

    it("says an unchanged line far from a change is one GitHub takes no comment on, in either column", () => {
        const commentable = { additions: [[7, 18]] as [number, number][], deletions: { "11": 11 } }
        const reasonOf = (side: "additions" | "deletions", line: number): string | null => {
            const taken = commentLines(whole, commentable, { side, start: line, end: line })

            return "reason" in taken ? taken.reason : null
        }

        expect(reasonOf("additions", 3)).toMatch(/only takes a comment on a line the pull request changes/)
        expect(reasonOf("deletions", 3)).toMatch(/only takes a comment on a line the pull request changes/)
        expect(reasonOf("deletions", 17)).toBeNull()
    })
})
