import { relative } from "node:path"

import type { ClaudeEvent } from "./claude"

/** What Claude is doing at one moment of an answer, and what that adds to the answer's tally. */
export type AskStep = {
    /** In words for the reader: "Reading core/mixins.py". */
    activity: string
    /** A file of the code that is being read, to count once however often it is opened. */
    file: string | null
    /** True for something looked up outside the code: a ticket, a pull request, git history, the web. */
    isLookup: boolean
}

const MAX_SHOWN_CHARACTERS = 70

function shorten(text: string): string {
    const oneLine = text.replace(/\s+/g, " ").trim()

    return oneLine.length > MAX_SHOWN_CHARACTERS ? `${oneLine.slice(0, MAX_SHOWN_CHARACTERS - 1)}…` : oneLine
}

function text(value: unknown): string {
    return typeof value === "string" ? value : ""
}

/** A path as the reader knows it: relative to the folder Claude works in. */
function inCheckout(path: string, directory: string): string {
    return path.startsWith("/") ? relative(directory, path) : path
}

function describeRead(path: string, directory: string): AskStep {
    const file = inCheckout(path, directory)
    const ticket = /^\.chapters\/tickets\/(.+)\.md$/.exec(file)
    const chapter = /^\.chapters\/chapter-(\d+)\.patch$/.exec(file)

    if (ticket) {
        return { activity: `Reading the ticket ${ticket[1]}`, file: null, isLookup: true }
    }
    if (chapter) {
        return { activity: `Reading chapter ${Number(chapter[1])}'s diff`, file: null, isLookup: false }
    }
    if (file === ".chapters/pull-request.md") {
        return { activity: "Reading the pull request's conversation", file: null, isLookup: true }
    }
    if (file.startsWith(".chapters/")) {
        return { activity: "Reading the list of chapters", file: null, isLookup: false }
    }

    return { activity: `Reading ${file}`, file, isLookup: false }
}

/** A lookup as Claude runs it: `.chapters/lookup ticket ENG-1`, `.chapters/lookup git log -3`. */
function describeCommand(command: string): AskStep {
    const words = command.trim().split(/\s+/)
    const [kind = "", subject = ""] = /(^|\/)\.chapters\/lookup$/.test(words[0] ?? "") ? words.slice(1) : []

    switch (kind) {
        case "ticket":
            return { activity: `Looking up ${subject} in Linear`, file: null, isLookup: true }
        case "pr":
            return {
                activity: subject ? `Looking up pull request #${subject} on GitHub` : "Looking up the pull request",
                file: null,
                isLookup: true,
            }
        case "issue":
            return { activity: `Looking up issue #${subject} on GitHub`, file: null, isLookup: true }
        case "git":
            return {
                activity: `Reading the history: git ${shorten(words.slice(2).join(" "))}`,
                file: null,
                isLookup: true,
            }
        default:
            // Claude Code lets a command that only reads run by itself, such as `ls` or `cat`.
            return { activity: `Running ${shorten(command)}`, file: null, isLookup: false }
    }
}

function hostOf(address: string): string {
    try {
        return new URL(address).hostname
    } catch {
        return "a page"
    }
}

function describeToolUse(name: string, input: Record<string, unknown>, directory: string): AskStep {
    switch (name) {
        case "Read":
            return describeRead(text(input.file_path), directory)
        case "Edit":
        case "MultiEdit":
            return {
                activity: `Changing ${inCheckout(text(input.file_path), directory)}`,
                file: null,
                isLookup: false,
            }
        case "NotebookEdit":
            return {
                activity: `Changing ${inCheckout(text(input.notebook_path || input.file_path), directory)}`,
                file: null,
                isLookup: false,
            }
        case "Write":
            return { activity: `Writing ${inCheckout(text(input.file_path), directory)}`, file: null, isLookup: false }
        case "Grep":
            return { activity: `Searching for ${shorten(text(input.pattern))}`, file: null, isLookup: false }
        case "Glob":
            return { activity: `Looking for files like ${shorten(text(input.pattern))}`, file: null, isLookup: false }
        case "Bash":
            return describeCommand(text(input.command))
        case "WebSearch":
            return { activity: `Searching the web for ${shorten(text(input.query))}`, file: null, isLookup: true }
        case "WebFetch":
            return { activity: `Reading ${hostOf(text(input.url))}`, file: null, isLookup: true }
        case "StructuredOutput":
            // With `--json-schema`, Claude hands in its answer through this call: the reply is being written.
            return { activity: "Writing the reply", file: null, isLookup: false }
        default:
            return { activity: `Using ${name}`, file: null, isLookup: false }
    }
}

/**
 * What one message of a run says Claude is doing, for the line under a question that is being answered. A
 * message with tool calls gives one step for each. A message with only words means the answer is being written.
 * Anything else, such as what a tool gave back, says nothing new.
 *
 * `directory` is the folder Claude works in, so that a file is named as the reader knows it.
 */
export function stepsOf(event: ClaudeEvent, directory: string): AskStep[] {
    if (event.type !== "assistant" || !Array.isArray(event.message?.content)) {
        return []
    }

    const blocks = event.message.content as { type?: string; name?: string; input?: Record<string, unknown> }[]
    const calls = blocks.filter((block) => block.type === "tool_use" && typeof block.name === "string")
    if (calls.length > 0) {
        return calls.map((call) => describeToolUse(call.name ?? "", call.input ?? {}, directory))
    }

    return blocks.some((block) => block.type === "text")
        ? [{ activity: "Writing the answer", file: null, isLookup: false }]
        : []
}
