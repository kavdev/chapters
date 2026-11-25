/**
 * The web pages Claude may open while it answers a question: those a web search returned, and those the question
 * names. It picks its own searches and reads what they find, but it can't open an address it made up. A page
 * planted in a pull request could otherwise have it open an address that carries what it read to whoever wrote it.
 * Anthropic's own fetch tool for the API keeps to the same rule.
 */

/** A page's address as it is kept on the list: its fragment left out, and always https, as WebFetch opens it. */
export function pageKey(address: unknown): string | null {
    if (typeof address !== "string") {
        return null
    }

    try {
        const url = new URL(address)
        if (url.protocol !== "https:" && url.protocol !== "http:") {
            return null
        }
        url.protocol = "https:"
        url.hash = ""

        return url.href
    } catch {
        return null
    }
}

/** The addresses written in a question. */
export function pagesIn(text: string): string[] {
    return [...text.matchAll(/https?:\/\/[^\s<>()"'`]+/g)].flatMap((match) => pageKey(match[0]) ?? [])
}

/** The addresses a web search returned. Each result is an object with a `url`, wherever in the answer it is. */
export function pagesOfSearch(response: unknown): string[] {
    if (Array.isArray(response)) {
        return response.flatMap(pagesOfSearch)
    }
    if (typeof response !== "object" || response === null) {
        return []
    }

    return Object.entries(response).flatMap(([key, value]) =>
        key === "url" ? (pageKey(value) ?? []) : pagesOfSearch(value),
    )
}
