/** The start of a fenced code block, or its end: three or more backticks or tildes. */
const FENCE = /^ {0,3}(`{3,}|~{3,})/

/**
 * Ends each quote in words the reader typed at the first line under it that does not start with `>`.
 *
 * Markdown carries a quote on into the next line unless a blank line comes between them, so a quoted sentence
 * with the reader's answer on the line under it would draw the answer inside the quote. In a message that line is
 * the reader's own, so a blank line is put before it. Lines in a fenced code block are left as they are.
 */
export function endQuotes(text: string): string {
    const ended: string[] = []
    /** The fence of the code block the line is in, or null outside one. */
    let fence: string | null = null
    let isAfterQuote = false

    for (const line of text.split("\n")) {
        const mark = FENCE.exec(line)?.[1]
        if (fence !== null) {
            // A block ends at a fence of the same character, at least as long, with nothing after it.
            if (mark && mark[0] === fence[0] && mark.length >= fence.length && line.trim() === mark) {
                fence = null
            }
        } else if (mark) {
            fence = mark
            isAfterQuote = false
        } else {
            const isQuote = /^ {0,3}>/.test(line)
            if (isAfterQuote && !isQuote && line.trim() !== "") {
                ended.push("")
            }
            isAfterQuote = isQuote
        }
        ended.push(line)
    }

    return ended.join("\n")
}
