/**
 * GitHub draws a comment's ```suggestion block as the change it proposes. Here it becomes that change written
 * out: the lines the thread is on as removed, and the suggested ones as added.
 */
export function withSuggestions(body: string, code: string): string {
    // GitHub keeps the line ends a comment was typed with, which from Windows carry a return.
    const text = body.replaceAll("\r", "")

    return text.replace(/```suggestion[^\n]*\n([\s\S]*?)```/g, (_whole, suggested: string) => {
        const removed = code === "" ? [] : code.split("\n").map((line) => `-${line}`)
        const added = suggested
            .replace(/\n$/, "")
            .split("\n")
            .map((line) => `+${line}`)

        return `**Suggested change**\n\n\`\`\`diff\n${[...removed, ...added].join("\n")}\n\`\`\``
    })
}
