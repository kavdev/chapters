import { describe, expect, it } from "vitest"

import { endQuotes } from "./quotes"

describe("endQuotes", () => {
    it("ends a quote at the first line that does not start with >", () => {
        expect(endQuotes("> A shared method would hide them.\n> So I'd leave them.\nI think it would help.")).toBe(
            "> A shared method would hide them.\n> So I'd leave them.\n\nI think it would help.",
        )
    })

    it("leaves a quote that already ends at a blank line, and words without one, alone", () => {
        const text = "> Quoted.\n\nAnswered.\nOn two lines."

        expect(endQuotes(text)).toBe(text)
    })

    it("leaves lines in a fenced code block alone", () => {
        const text = "```\n> not a quote\nplain\n```\n> quoted\nanswer"

        expect(endQuotes(text)).toBe("```\n> not a quote\nplain\n```\n> quoted\n\nanswer")
    })
})
