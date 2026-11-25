import { describe, expect, it } from "vitest"

import {
    commitCommentBody,
    linesOfHunk,
    linesOfPatch,
    matchMentionable,
    oldLineOf,
    parseCommitComment,
    placeThread,
    takesComment,
    threadSummary,
} from "./reviewThread"

const FIRST = `diff --git a/app.env b/app.env
--- a/app.env
+++ b/app.env
@@ -1,3 +1,5 @@
 NAME="app"
+KEY=""
+ID=""
 PORT=80
 }
`

const SECOND = `diff --git a/app.env b/app.env
--- a/app.env
+++ b/app.env
@@ -2,5 +2,6 @@
 KEY=""
 ID=""
-PORT=80
+PORT=8080
+HOST=""
 }
 }
`

describe("linesOfPatch", () => {
    it("numbers each side's lines and says which the commit changes", () => {
        const lines = linesOfPatch(FIRST)

        expect(lines.additions.get(2)).toEqual({ text: 'KEY=""', isChanged: true })
        expect(lines.additions.get(4)).toEqual({ text: "PORT=80", isChanged: false })
        expect(lines.deletions.get(2)).toEqual({ text: "PORT=80", isChanged: false })
        expect(linesOfPatch(SECOND).deletions.get(4)).toEqual({ text: "PORT=80", isChanged: true })
    })
})

describe("linesOfHunk", () => {
    it("keeps one side's lines, the commented one last", () => {
        const hunk = '@@ -1,3 +1,5 @@\n NAME="app"\n-OLD=""\n+KEY=""\n+ID=""'

        expect(linesOfHunk(hunk, "additions")).toEqual(['NAME="app"', 'KEY=""', 'ID=""'])
        expect(linesOfHunk(hunk, "deletions")).toEqual(['NAME="app"', 'OLD=""'])
    })
})

describe("placeThread", () => {
    const chapters = [
        { changeKey: "first", lines: linesOfPatch(FIRST) },
        { changeKey: "second", lines: linesOfPatch(SECOND) },
    ]

    it("puts a thread in the chapter that adds its line, not one that only shows it", () => {
        const lead = ['NAME="app"', 'KEY=""', 'ID=""']

        expect(placeThread({ side: "additions", line: 3, lead }, chapters)).toEqual({ changeKey: "first", line: 3 })
    })

    it("finds a removed line on the old side of the chapter that removes it", () => {
        const lead = ['ID=""', "PORT=80"]

        expect(placeThread({ side: "deletions", line: 4, lead }, chapters)).toEqual({ changeKey: "second", line: 4 })
    })

    it("tells two lines with the same text apart by the lines that lead up to them", () => {
        // "}" is in both chapters, twice in the second. The comment was on the one after HOST.
        const lead = ["PORT=8080", 'HOST=""', "}"]

        expect(placeThread({ side: "additions", line: 6, lead }, chapters)).toEqual({ changeKey: "second", line: 6 })
    })

    it("goes by the line number when the code says no more", () => {
        expect(placeThread({ side: "additions", line: 7, lead: ["}"] }, chapters)).toEqual({
            changeKey: "second",
            line: 7,
        })
    })

    it("finds nothing for a line no chapter has", () => {
        expect(placeThread({ side: "additions", line: 3, lead: ['GONE=""'] }, chapters)).toBeNull()
        expect(placeThread({ side: "additions", line: 3, lead: [] }, chapters)).toBeNull()
    })
})

describe("threadSummary", () => {
    const threadWith = (body: string) =>
        threadSummary({ comments: [{ body }] } as unknown as Parameters<typeof threadSummary>[0])

    it("is the first comment's words on one line, without its code", () => {
        expect(threadWith("Needs a value.\n\n```ts\nconst a = 1\n```\nThanks.")).toBe("Needs a value. Thanks.")
    })

    it("says so when the comment is a suggested change", () => {
        expect(threadWith('```suggestion\nID="x"\n```')).toBe("Suggested change")
    })
})

describe("oldLineOf", () => {
    it("finds where an unchanged line was before the patch, inside a hunk and outside one", () => {
        // FIRST adds two lines after line 1, so what follows moved down by two.
        expect(oldLineOf(FIRST, 1)).toBe(1)
        expect(oldLineOf(FIRST, 4)).toBe(2)
        expect(oldLineOf(FIRST, 40)).toBe(38)
    })

    it("is null for a line the patch adds", () => {
        expect(oldLineOf(FIRST, 2)).toBeNull()
        expect(oldLineOf(FIRST, 3)).toBeNull()
    })

    it("leaves a line where it is when the patch is empty", () => {
        expect(oldLineOf("", 12)).toBe(12)
    })

    it("counts a hunk that only adds, which names the line before it", () => {
        const onlyAdds = "@@ -5,0 +6,2 @@\n+one\n+two\n"

        expect(oldLineOf(onlyAdds, 5)).toBe(5)
        expect(oldLineOf(onlyAdds, 6)).toBeNull()
        expect(oldLineOf(onlyAdds, 8)).toBe(6)
    })
})

describe("takesComment", () => {
    const commentable = { additions: [[18, 25]] as [number, number][], deletions: { "61": 59 } }

    it("takes a line inside a range of the new side, and a removed line that GitHub can number", () => {
        expect(takesComment(commentable, { side: "additions", start: 21, end: 21 })).toBe(true)
        expect(takesComment(commentable, { side: "additions", start: 3, end: 3 })).toBe(false)
        expect(takesComment(commentable, { side: "deletions", start: 61, end: 61 })).toBe(true)
        expect(takesComment(commentable, { side: "deletions", start: 22, end: 22 })).toBe(false)
    })

    it("wants both ends of a range, and takes nothing for a file it knows nothing of", () => {
        expect(takesComment(commentable, { side: "additions", start: 24, end: 27 })).toBe(false)
        expect(takesComment(undefined, { side: "additions", start: 21, end: 21 })).toBe(false)
    })
})

describe("a comment on a commit", () => {
    it("opens with a line that names the commit, and is read back by it", () => {
        const body = commitCommentBody(
            { sha: "37ca3f0abcdef", subject: "Fixed the end date (again). ENG-1" },
            " Looks right. ",
        )

        expect(body).toBe("On 37ca3f0 (Fixed the end date (again). ENG-1):\n\nLooks right.")
        expect(parseCommitComment(body)).toEqual({
            sha: "37ca3f0",
            subject: "Fixed the end date (again). ENG-1",
            words: "Looks right.",
        })
    })

    it("is not seen in a comment that only starts alike", () => {
        expect(parseCommitComment("On second thought, no.")).toBeNull()
        expect(parseCommitComment("Fine.\n\nOn 37ca3f0 (Fixed the end date.):")).toBeNull()
    })
})

describe("matchMentionable", () => {
    const person = (handle: string, name: string | null) => ({ handle, name, avatarUrl: null, isTeam: false })
    const team = (handle: string, name: string) => ({ handle, name, avatarUrl: null, isTeam: true })
    const everyone = [
        person("samlee", "Sam Lee"),
        person("leeward", null),
        person("mona", "Mona Salem"),
        team("acme/backend", "Backend"),
        team("acme/sales", "Sales"),
    ]
    const handles = (typed: string): string[] => matchMentionable(everyone, typed).map((each) => each.handle)

    it("offers everyone for nothing typed, people before teams", () => {
        expect(handles("")).toEqual(["samlee", "leeward", "mona", "acme/backend", "acme/sales"])
    })

    it("matches a handle or a name, the ones that start with what was typed first", () => {
        expect(handles("lee")).toEqual(["samlee", "leeward"])
        expect(handles("sa")).toEqual(["samlee", "mona", "acme/sales"])
    })

    it("finds a team by its own name or by the organization's", () => {
        expect(handles("back")).toEqual(["acme/backend"])
        expect(handles("acme/")).toEqual(["acme/backend", "acme/sales"])
    })
})

describe("linesOfPatch at the end of a patch", () => {
    it("reads no line past what a hunk's header counts", () => {
        const patch = "--- a/notes.md\n+++ b/notes.md\n@@ -1,2 +1,3 @@\n one\n+two\n three\n"
        const lines = linesOfPatch(patch)

        expect([...lines.additions.keys()]).toEqual([1, 2, 3])
        expect([...lines.deletions.keys()]).toEqual([1, 2])
    })
})
