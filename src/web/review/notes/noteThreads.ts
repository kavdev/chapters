import { isWaitingToBeSent, threadState, type Note } from "../../../shared/note"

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
