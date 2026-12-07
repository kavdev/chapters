import type { ExtraProps } from "react-markdown"

/** An element of the tree that Markdown is read into before it is drawn. */
type MarkdownElement = NonNullable<ExtraProps["node"]>

export type FencedCode = {
    code: string
    /** What the fence names after its backticks, such as `ts`, in lowercase. Null for a fence that names nothing. */
    language: string | null
}

/**
 * The code of a `<pre>` that a fence of Markdown made: its text, and the language the fence names. Null for any
 * other `<pre>`, such as one written as HTML with more than code in it, which is drawn as it is.
 */
export function fencedCode(pre: MarkdownElement | undefined): FencedCode | null {
    // HTML written by hand may have line ends around the code, which are not part of it.
    const children = pre?.children.filter((child) => child.type !== "text" || child.value.trim() !== "") ?? []
    const [code] = children
    if (children.length !== 1 || code?.type !== "element" || code.tagName !== "code") {
        return null
    }

    let text = ""
    for (const child of code.children) {
        if (child.type !== "text") {
            return null
        }
        text += child.value
    }

    const classNames = Array.isArray(code.properties.className) ? code.properties.className : []
    const named = classNames.map(String).find((className) => className.startsWith("language-"))

    return {
        // A fence's code ends with the line end before its closing backticks.
        code: text.replace(/\n$/, ""),
        language: named ? named.slice("language-".length).toLowerCase() : null,
    }
}
