import { describe, expect, it } from "vitest"

import { pageKey, pagesIn, pagesOfSearch } from "./webPages"

describe("pagesOfSearch", () => {
    it("finds every result's address in a web search's answer, as Claude Code hands it to a hook", () => {
        const response = {
            query: "git grep options",
            results: [
                {
                    tool_use_id: "srvtoolu_1",
                    content: [{ title: "git-grep", url: "https://git-scm.com/docs/git-grep#_options" }],
                },
                "A summary the search wrote, with https://not-a-result.example in it.",
            ],
        }

        expect(pagesOfSearch(response)).toEqual(["https://git-scm.com/docs/git-grep"])
    })
})

describe("pageKey", () => {
    it("keeps a page by its address without the fragment, as https", () => {
        expect(pageKey("http://example.com/docs?page=2#top")).toBe("https://example.com/docs?page=2")
        expect(pageKey("file:///etc/hostname")).toBeNull()
        expect(pageKey(42)).toBeNull()
    })
})

describe("pagesIn", () => {
    it("finds the addresses written in a question", () => {
        expect(pagesIn("Does (https://react.dev/reference/react/useMemo) say so?")).toEqual([
            "https://react.dev/reference/react/useMemo",
        ])
    })
})
