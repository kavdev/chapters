/**
 * The small part of Markdown a guide may use: paragraphs, bullet and numbered lists, `code`, **bold** and
 * *italic*. Guides are written by a model, and a few bullets or a marked identifier read better than a block of
 * prose. Anything else it writes, such as a heading or a link, is shown as the plain text it is.
 *
 * The text is parsed into a tree and drawn as elements, never set as HTML, so nothing in it can run.
 */

export type Inline =
    | { kind: "text"; text: string }
    | { kind: "code"; text: string }
    | { kind: "bold"; children: Inline[] }
    | { kind: "italic"; children: Inline[] }

export type Block = { kind: "paragraph"; children: Inline[] } | { kind: "list"; isOrdered: boolean; items: Inline[][] }

const BULLET = /^\s*[-*]\s+/
const NUMBER = /^\s*\d+[.)]\s+/

/** Code first, so that stars and underscores inside it are left alone; then bold, then italic. */
const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+?\*\*)|(\*[^*\s][^*\n]*?\*)|(\b_[^_\s][^_\n]*?_\b)/

export function parseInline(text: string): Inline[] {
    const parts: Inline[] = []
    let rest = text

    while (rest.length > 0) {
        const match = INLINE.exec(rest)
        if (!match) {
            parts.push({ kind: "text", text: rest })
            break
        }

        if (match.index > 0) {
            parts.push({ kind: "text", text: rest.slice(0, match.index) })
        }

        const [whole, code, bold, starItalic, underscoreItalic] = match
        if (code) {
            parts.push({ kind: "code", text: code.slice(1, -1) })
        } else if (bold) {
            parts.push({ kind: "bold", children: parseInline(bold.slice(2, -2)) })
        } else {
            const italic = starItalic ?? underscoreItalic ?? ""
            parts.push({ kind: "italic", children: parseInline(italic.slice(1, -1)) })
        }

        rest = rest.slice(match.index + whole.length)
    }

    return parts
}

/**
 * Splits text into paragraphs and lists. Lines that start with a bullet or a number form a list. A line that
 * follows a list item without a marker of its own continues that item. Everything else is a paragraph, which a
 * blank line or a list ends.
 */
export function parseMarkdown(text: string): Block[] {
    const blocks: Block[] = []
    let paragraph: string[] = []
    let list: { isOrdered: boolean; items: string[] } | null = null

    function endParagraph(): void {
        if (paragraph.length > 0) {
            blocks.push({ kind: "paragraph", children: parseInline(paragraph.join(" ")) })
            paragraph = []
        }
    }

    function endList(): void {
        if (list) {
            blocks.push({ kind: "list", isOrdered: list.isOrdered, items: list.items.map(parseInline) })
            list = null
        }
    }

    for (const line of text.split("\n")) {
        const marker = BULLET.exec(line) ?? NUMBER.exec(line)

        if (line.trim() === "") {
            endParagraph()
            endList()
        } else if (marker) {
            const isOrdered = NUMBER.test(line)
            endParagraph()
            if (list && list.isOrdered !== isOrdered) {
                endList()
            }
            list ??= { isOrdered, items: [] }
            list.items.push(line.slice(marker[0].length).trim())
        } else if (list) {
            const lastItem = list.items.length - 1
            list.items[lastItem] = `${list.items[lastItem]} ${line.trim()}`
        } else {
            paragraph.push(line.trim())
        }
    }

    endParagraph()
    endList()

    return blocks
}
