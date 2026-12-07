/** The most sentences a paragraph of Claude's has, in an answer or a reply. Claude is told the same. */
const MAX_SENTENCES = 3

/** A line that opens or closes code set off by a fence. */
const FENCE = /^\s*(```|~~~)/

/**
 * A line that is not a paragraph's: a list item, a heading, a quote, a table row, a rule, or anything set in from
 * the margin, which belongs to the list item or the code above it.
 */
const NOT_PROSE = /^(\s+\S|[-*+]\s|\d+[.)]\s|#{1,6}\s|>|\||(-{3,}|={3,}|\*{3,}|_{3,})\s*$)/

/** What holds full stops of its own and is never split: code in backticks, a link, a bare address. */
const UNSPLIT = /`+[^`]*`+|\[[^\]]*\]\([^)]*\)|https?:\/\/\S+/g

/** Where one sentence ends and the next starts: after its mark, at a capital letter or at code. */
const BETWEEN_SENTENCES = /(?<=[.!?]["')\]*_]*)\s+(?=["'([*_]*(?:\p{Lu}|\uE000))/u

/** What ends in a full stop inside a sentence. */
const ENDS_MID_SENTENCE = /\b(e\.g|i\.e|vs|cf)\.$/i

/**
 * The sentences of a paragraph, in order, each with its own words untouched. What is never split is put aside
 * first, with a character no text holds in its place, and put back at the end.
 */
function sentencesOf(paragraph: string): string[] {
    const kept: string[] = []
    const masked = paragraph.replace(UNSPLIT, (found) => `\uE000${kept.push(found) - 1}\uE000`)

    const sentences: string[] = []
    for (const piece of masked.split(BETWEEN_SENTENCES)) {
        const before = sentences.at(-1)
        if (before !== undefined && ENDS_MID_SENTENCE.test(before)) {
            sentences[sentences.length - 1] = `${before} ${piece}`
        } else {
            sentences.push(piece)
        }
    }

    return sentences.map((sentence) =>
        sentence.replace(/\uE000(\d+)\uE000/g, (_whole, position) => kept[Number(position)] ?? ""),
    )
}

/**
 * A paragraph as it is kept. One of three sentences or fewer stays as it is written. A longer one keeps its
 * first sentence, and each sentence after it becomes an item of a list. A last line that leads into the list
 * under the paragraph ("The fix:") stays with that list.
 */
function shortened(lines: readonly string[], leadsIntoWhatFollows: boolean): readonly string[] {
    const sentences = sentencesOf(lines.join("\n"))
    const leadIn = leadsIntoWhatFollows && sentences.at(-1)?.trimEnd().endsWith(":") ? sentences.pop() : undefined
    const [first, ...rest] = sentences
    if (first === undefined || sentences.length <= MAX_SENTENCES) {
        return lines
    }

    const items = rest.map((sentence) => `- ${sentence.replace(/\s*\n\s*/g, " ")}`)

    return [first, "", ...items, ...(leadIn === undefined ? [] : ["", leadIn])]
}

/**
 * Markdown of Claude's with no paragraph longer than three sentences, for the narrow thread it is read in.
 *
 * Claude is told to write that way and mostly does. This sets right what it does not: a longer paragraph keeps its
 * first sentence, and the ones after it become a list. No word is changed or left out. Lists, code, quotes and
 * headings stay as they are.
 */
export function withShortParagraphs(markdown: string): string {
    const output: string[] = []
    let paragraph: string[] = []
    let isInFence = false
    // True under a list item, a quote or the like, where a plain line carries on with it and starts no paragraph.
    let isCarryingOn = false

    const close = (leadsIntoWhatFollows: boolean): void => {
        output.push(...shortened(paragraph, leadsIntoWhatFollows))
        paragraph = []
    }

    for (const line of markdown.split("\n")) {
        const isFence = FENCE.test(line)
        if (isFence || isInFence) {
            close(false)
            isInFence = isFence ? !isInFence : isInFence
            isCarryingOn = false
            output.push(line)
        } else if (line.trim() === "") {
            close(false)
            isCarryingOn = false
            output.push(line)
        } else if (NOT_PROSE.test(line)) {
            close(true)
            isCarryingOn = true
            output.push(line)
        } else if (isCarryingOn) {
            output.push(line)
        } else {
            paragraph.push(line)
        }
    }
    close(false)

    return output.join("\n")
}
