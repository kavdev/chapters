import { isResolved, isWaitingToBeSent, threadState, type Note, type ThreadState } from "../../../shared/note"

/** Where an open thread can stand. A note that was sent, with nothing said since, is not open. */
export type OpenThreadState = Exclude<ThreadState, "sent">

/** The states of an open thread, in the order the panel lists them: what waits on the reader comes first. */
export const OPEN_THREAD_STATES: readonly OpenThreadState[] = ["waiting", "replying", "failed", "decided"]

/**
 * The notes of a review whose conversation is still open, by where each stands. A question to Claude is not
 * among them, since it is answered where it stands, and neither is a note that went to an agent and has had
 * nothing said under it since. Each group keeps the order the notes came in.
 */
export function openThreadsOf(notes: readonly Note[]): Record<OpenThreadState, Note[]> {
    const groups: Record<OpenThreadState, Note[]> = { waiting: [], replying: [], failed: [], decided: [] }
    for (const note of notes) {
        const state = threadState(note)
        if (state !== null && state !== "sent") {
            groups[state].push(note)
        }
    }

    return groups
}

/**
 * What the reader decided under a note, in one line: that the thread is resolved, the option picked, or the first
 * line of what was typed. Null for a note the reader has said nothing under, which stands as it was written.
 */
export function decisionOf(note: Note): string | null {
    if (isResolved(note)) {
        return "Resolved"
    }

    const last = note.replies.findLast((reply) => reply.author === "reader" && !reply.resolved)
    const firstLine = last?.body.trim().split("\n")[0]?.trim() ?? ""

    return firstLine === "" ? null : firstLine
}

/** A word or two on where a note's conversation stands, in the color the lists of notes tag it with. */
export type ThreadTag = { label: string; tone: "ask" | "replied" | "plain" }

/**
 * The tag of a note whose conversation has something going on: Claude is replying, a reply did not come, or it
 * waits on the reader. Null for a note with nothing more to say than whether it was sent.
 */
export function threadTag(note: Note): ThreadTag | null {
    switch (threadState(note)) {
        case "replying":
            return { label: "Claude is replying", tone: "ask" }
        case "failed":
            return { label: "no reply came", tone: "plain" }
        case "waiting":
            return {
                label: note.replies.at(-1)?.author === "agent" ? "agent replied" : "waits on you",
                tone: "replied",
            }
        default:
            return null
    }
}

/**
 * Whether a note starts ticked among the notes to copy for an agent: it waits to be sent, and nothing under it
 * is still open. A note Claude is replying under, or one with a choice the reader has yet to make, would reach
 * the agent undecided.
 */
export function isReadyToSend(note: Note): boolean {
    const state = threadState(note)

    return isWaitingToBeSent(note) && state !== "waiting" && state !== "replying"
}
