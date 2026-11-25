import { appendFile, readFile } from "node:fs/promises"

import { pageKey, pagesOfSearch } from "../server/webPages"

type HookEvent = {
    hook_event_name?: string
    tool_name?: string
    tool_input?: { url?: unknown }
    tool_response?: unknown
}

/**
 * Claude Code's hook while Claude answers a question in a review, which keeps it to the pages on the note's list
 * (see `server/webPages`). After a web search, the addresses it returned are added to the list. Before WebFetch
 * opens a page, it is let through when its address is on the list.
 *
 * Claude may not use WebFetch without asking, and nobody is asked, so a fetch this hook doesn't let through is
 * refused. If the hook fails, nothing is let through.
 */
export async function webPagesHook(listFile: string): Promise<void> {
    // Claude Code hands the event over a socket, which can't be opened as /dev/stdin.
    const chunks: Buffer[] = []
    for await (const chunk of process.stdin) {
        chunks.push(chunk as Buffer)
    }
    const event = JSON.parse(Buffer.concat(chunks).toString("utf8")) as HookEvent

    if (event.hook_event_name === "PostToolUse" && event.tool_name === "WebSearch") {
        const pages = pagesOfSearch(event.tool_response)
        await appendFile(listFile, pages.map((page) => `${page}\n`).join(""))
        return
    }

    if (event.hook_event_name === "PreToolUse" && event.tool_name === "WebFetch") {
        const listed = new Set((await readFile(listFile, "utf8").catch(() => "")).split("\n"))
        const page = pageKey(event.tool_input?.url)
        const isListed = page !== null && listed.has(page)

        console.log(
            JSON.stringify({
                hookSpecificOutput: {
                    hookEventName: "PreToolUse",
                    permissionDecision: isListed ? "allow" : "deny",
                    permissionDecisionReason: isListed
                        ? "A web search returned this page."
                        : "Only a page that a web search returned, or that the question names, can be opened. Search for it first.",
                },
            }),
        )
    }
}
