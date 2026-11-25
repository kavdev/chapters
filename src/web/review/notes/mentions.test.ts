import { describe, expect, it } from "vitest"

import { mentionAt, withMention } from "./mentions"

describe("mentionAt", () => {
    it("finds the mention the caret is at the end of", () => {
        expect(mentionAt("@ka", 3)).toEqual({ start: 0, typed: "ka" })
        expect(mentionAt("cc @", 4)).toEqual({ start: 3, typed: "" })
        expect(mentionAt("ask (@acmecorp/eng", 18)).toEqual({ start: 5, typed: "acmecorp/eng" })
    })

    it("finds none in an address, after the mention has ended, or with the caret elsewhere", () => {
        expect(mentionAt("mail me@example", 15)).toBeNull()
        expect(mentionAt("@jsmith done", 12)).toBeNull()
        expect(mentionAt("@jsmith done", 0)).toBeNull()
    })
})

describe("withMention", () => {
    it("finishes the mention with the handle and a space, and keeps what follows", () => {
        const text = "cc @ka please"
        const mention = mentionAt(text, 6)

        expect(mention && withMention(text, 6, mention, "jsmith")).toEqual({ text: "cc @jsmith please", caret: 11 })
    })
})
