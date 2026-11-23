import { describe, expect, it } from "vitest"

import { parseInline, parseMarkdown } from "./parseMarkdown"

describe("parseInline", () => {
    it("marks code, bold and italic, and leaves the rest as text", () => {
        expect(parseInline("Check `formatDayBound` for the **end** bound, *not* the start.")).toEqual([
            { kind: "text", text: "Check " },
            { kind: "code", text: "formatDayBound" },
            { kind: "text", text: " for the " },
            { kind: "bold", children: [{ kind: "text", text: "end" }] },
            { kind: "text", text: " bound, " },
            { kind: "italic", children: [{ kind: "text", text: "not" }] },
            { kind: "text", text: " the start." },
        ])
    })

    it("leaves stars and underscores inside code alone", () => {
        expect(parseInline("`snake_case_name` and `a * b * c`")).toEqual([
            { kind: "code", text: "snake_case_name" },
            { kind: "text", text: " and " },
            { kind: "code", text: "a * b * c" },
        ])
    })

    it("does not read an identifier's underscores or a lone star as emphasis", () => {
        expect(parseInline("start_time and estimated_arrival_time, 2 * 3")).toEqual([
            { kind: "text", text: "start_time and estimated_arrival_time, 2 * 3" },
        ])
    })
})

describe("parseMarkdown", () => {
    it("reads plain prose as paragraphs, split at blank lines", () => {
        const blocks = parseMarkdown("One sentence\nthat wraps.\n\nAnother paragraph.")

        expect(blocks).toEqual([
            { kind: "paragraph", children: [{ kind: "text", text: "One sentence that wraps." }] },
            { kind: "paragraph", children: [{ kind: "text", text: "Another paragraph." }] },
        ])
    })

    it("reads bullets right after a sentence as a list, and joins a wrapped item", () => {
        const blocks = parseMarkdown("Read in this order:\n- the util\n  that is new\n- the chip")

        expect(blocks).toEqual([
            { kind: "paragraph", children: [{ kind: "text", text: "Read in this order:" }] },
            {
                kind: "list",
                isOrdered: false,
                items: [[{ kind: "text", text: "the util that is new" }], [{ kind: "text", text: "the chip" }]],
            },
        ])
    })

    it("tells a numbered list from a bulleted one", () => {
        const blocks = parseMarkdown("1. first\n2. second\n- loose")

        expect(blocks.map((block) => (block.kind === "list" ? [block.isOrdered, block.items.length] : null))).toEqual([
            [true, 2],
            [false, 1],
        ])
    })

    it("shows a heading or a link as the text it is", () => {
        expect(parseMarkdown("# Heading with [a link](https://example.com)")).toEqual([
            { kind: "paragraph", children: [{ kind: "text", text: "# Heading with [a link](https://example.com)" }] },
        ])
    })
})
