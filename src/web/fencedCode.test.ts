import { describe, expect, it } from "vitest"

import { fencedCode } from "./fencedCode"

type MarkdownElement = NonNullable<Parameters<typeof fencedCode>[0]>
type MarkdownChild = MarkdownElement["children"][number]

function element(tagName: string, children: MarkdownChild[], className?: string[]): MarkdownElement {
    return { type: "element", tagName, properties: className ? { className } : {}, children }
}

function text(value: string): MarkdownChild {
    return { type: "text", value }
}

describe("fencedCode", () => {
    it("reads the code of a fence and the language it names", () => {
        const pre = element("pre", [element("code", [text("const a = 1\nconst b = 2\n")], ["language-TSX"])])

        expect(fencedCode(pre)).toEqual({ code: "const a = 1\nconst b = 2", language: "tsx" })
    })

    it("reads a fence that names no language as code in none", () => {
        const pre = element("pre", [element("code", [text("npm test\n")])])

        expect(fencedCode(pre)).toEqual({ code: "npm test", language: null })
    })

    it("reads the code of a block written as HTML, with the line ends around it left out", () => {
        const pre = element("pre", [text("\n"), element("code", [text("a "), text("b")]), text("\n")])

        expect(fencedCode(pre)).toEqual({ code: "a b", language: null })
    })

    it("leaves a block with more than code in it alone", () => {
        expect(fencedCode(element("pre", [text("plain words")]))).toBeNull()
        expect(fencedCode(element("pre", [element("code", [text("a")]), element("code", [text("b")])]))).toBeNull()
        expect(fencedCode(element("pre", [element("code", [element("b", [text("bold")])])]))).toBeNull()
        expect(fencedCode(undefined)).toBeNull()
    })
})
