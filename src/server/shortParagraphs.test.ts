import { describe, expect, it } from "vitest"

import { withShortParagraphs } from "./shortParagraphs"

describe("withShortParagraphs", () => {
    it("leaves what keeps to three sentences as it is written", () => {
        const reply = [
            "Agreed. It is read on every render. Nothing later changes it.",
            "",
            "The rename touches:",
            "- `src/web/phone.ts:28`. And its comment. And the test. And the docs.",
            "  A line that carries on. With more. And more. And more still.",
            "And one that is not set in. With more. And more. And more still.",
            "",
            "```ts",
            "const one = 1. Two. Three. Four. Five.",
            "```",
            "",
            "> A quote. Of four. Short. Sentences.",
        ].join("\n")

        expect(withShortParagraphs(reply)).toBe(reply)
    })

    it("keeps the first sentence of a longer paragraph, and lists the ones after it", () => {
        const reply = [
            "Yes, worth doing. It is called during render in two places. So the menus stay stale.",
            "The stylesheet updates live! Does a later chapter touch it? No.",
        ].join("\n")

        expect(withShortParagraphs(reply)).toBe(
            [
                "Yes, worth doing.",
                "",
                "- It is called during render in two places.",
                "- So the menus stay stale.",
                "- The stylesheet updates live!",
                "- Does a later chapter touch it?",
                "- No.",
            ].join("\n"),
        )
    })

    it("never splits code, a link, a number, or an e.g.", () => {
        const reply =
            "It is in `a.b. Then c.d` at `src/web/phone.ts:28`. See [the docs. Really](https://example.com/a. B) for more, e.g. Opus 5.5. That is all."

        expect(withShortParagraphs(reply)).toBe(reply)
        expect(withShortParagraphs(`${reply} One more. And another.`)).toBe(
            [
                "It is in `a.b. Then c.d` at `src/web/phone.ts:28`.",
                "",
                "- See [the docs. Really](https://example.com/a. B) for more, e.g. Opus 5.5.",
                "- That is all.",
                "- One more.",
                "- And another.",
            ].join("\n"),
        )
    })

    it("keeps the line that leads into a list with that list", () => {
        const fits = ["One. Two. Three. The fix:", "- In `phone.ts`.", "- In its callers."].join("\n")
        const runsLong = ["One. Two. Three. Four. The fix:", "- In `phone.ts`.", "- In its callers."].join("\n")

        expect(withShortParagraphs(fits)).toBe(fits)
        expect(withShortParagraphs(runsLong)).toBe(
            [
                "One.",
                "",
                "- Two.",
                "- Three.",
                "- Four.",
                "",
                "The fix:",
                "- In `phone.ts`.",
                "- In its callers.",
            ].join("\n"),
        )
    })
})
