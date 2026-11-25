import { describe, expect, it } from "vitest"

import { linkChapters } from "./chapterLinks"

const chapters = [
    { number: 2, sha: "b859366aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" },
    { number: 5, sha: "a0298f1bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" },
]
const linkToFive = "[chapter 5 · a0298f1](#chapter-a0298f1bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb)"

describe("linkChapters", () => {
    it("links a SHA of the review, bare or as a code span of its own", () => {
        expect(linkChapters("That is fixed in `a0298f1`.", chapters)).toBe(`That is fixed in ${linkToFive}.`)
        expect(linkChapters("See a0298f1bbbb for the fix.", chapters)).toBe(`See ${linkToFive} for the fix.`)
    })

    it("leaves a SHA inside longer code alone", () => {
        const text = "Run `git show a0298f1`:\n\n```\ncommit a0298f1\n```"

        expect(linkChapters(text, chapters)).toBe(text)
    })

    it("leaves hex that names no chapter alone", () => {
        expect(linkChapters("The color `deadbeef` and 1234567.", chapters)).toBe("The color `deadbeef` and 1234567.")
    })
})
