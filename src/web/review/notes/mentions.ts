/** An @ that is being typed in a comment: where it starts in the text, and what follows it so far. */
type OpenMention = { start: number; typed: string }

/**
 * The mention the caret is at the end of, or null when it is not in one. A mention starts at an @ that opens the
 * text or follows a space or a bracket, and runs over what a GitHub login or `organization/team` is made of.
 */
export function mentionAt(text: string, caret: number): OpenMention | null {
    const match = /(?:^|[\s([])@([A-Za-z0-9-]*(?:\/[A-Za-z0-9-]*)?)$/.exec(text.slice(0, caret))
    if (!match) {
        return null
    }

    const typed = match[1] ?? ""

    return { start: caret - typed.length - 1, typed }
}

/** The text with an open mention finished as `@handle `, and where the caret goes after it. */
export function withMention(
    text: string,
    caret: number,
    mention: OpenMention,
    handle: string,
): { text: string; caret: number } {
    const finished = `@${handle} `

    return {
        text: `${text.slice(0, mention.start)}${finished}${text.slice(caret).replace(/^ /, "")}`,
        caret: mention.start + finished.length,
    }
}
