import { describe, expect, it } from "vitest"

import { withSuggestions } from "./suggestions"

describe("withSuggestions", () => {
    it("writes a suggestion out as the lines it takes away and the lines it puts in", () => {
        const body = 'Needs a value.\n\n```suggestion\nID="acmecorp"\n```\n\nThanks.'

        expect(withSuggestions(body, 'ID=""')).toBe(
            'Needs a value.\n\n**Suggested change**\n\n```diff\n-ID=""\n+ID="acmecorp"\n```\n\nThanks.',
        )
    })

    it("leaves any other code block, and a comment without one, as it is", () => {
        expect(withSuggestions("```ts\nconst a = 1\n```", "x")).toBe("```ts\nconst a = 1\n```")
        expect(withSuggestions("Fine by me.", "x")).toBe("Fine by me.")
    })
})
