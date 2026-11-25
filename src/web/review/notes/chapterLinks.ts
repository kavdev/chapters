/** A chapter as a link to it needs it: its number and its commit. */
type LinkedChapter = { number: number; sha: string }

/** The start of a link that opens a chapter. The rest of the link is the chapter's full SHA. */
export const CHAPTER_LINK_PREFIX = "#chapter-"

const SHA = /\b[0-9a-f]{7,40}\b/g
/** A fenced block or a code span: the stretches of Markdown where a link would be shown as its own source. */
const CODE = /(```[\s\S]*?```|`[^`\n]*`)/

function linkTo(chapter: LinkedChapter): string {
    return `[chapter ${chapter.number} · ${chapter.sha.slice(0, 7)}](${CHAPTER_LINK_PREFIX}${chapter.sha})`
}

/**
 * Turns the commit SHAs in a Markdown text into links to the chapters they name, so "fixed in `a1b2c3d`" can be
 * followed with a click. A SHA counts when it starts the SHA of one of the review's commits. It is linked when
 * it stands in the text or is all there is in a code span; inside longer code it is left alone.
 */
export function linkChapters(text: string, chapters: readonly LinkedChapter[]): string {
    const chapterOf = (sha: string): LinkedChapter | undefined =>
        chapters.find((chapter) => chapter.sha.startsWith(sha))

    return text
        .split(CODE)
        .map((piece) => {
            if (piece.startsWith("```")) {
                return piece
            }
            if (piece.startsWith("`")) {
                const chapter = chapterOf(piece.slice(1, -1).trim())

                return chapter && /^[0-9a-f]{7,40}$/.test(piece.slice(1, -1).trim()) ? linkTo(chapter) : piece
            }

            return piece.replace(SHA, (sha) => {
                const chapter = chapterOf(sha)

                return chapter ? linkTo(chapter) : sha
            })
        })
        .join("")
}
