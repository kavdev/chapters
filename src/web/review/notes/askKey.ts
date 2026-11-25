import type { ComposerMode } from "./useNoteEditing"

/**
 * The keys that say what the words in a box are to be. A plain click starts a note. With Ctrl held, or Command
 * on a Mac, it starts a question to Claude, and with Alt held a comment on GitHub.
 *
 * While one is held the page's root carries `data-ask-key` or `data-github-key`, which is what turns the + in a
 * diff's gutter and the note buttons Claude's orange or GitHub's violet. That is done with an attribute and not
 * with state, because the + is drawn by the diff library far below anything that could be told to draw again.
 */
let held: ComposerMode = "note"

function setHeld(mode: ComposerMode): void {
    if (mode !== held) {
        held = mode
        document.documentElement.toggleAttribute("data-ask-key", mode === "ask")
        document.documentElement.toggleAttribute("data-github-key", mode === "github")
    }
}

/** What a click or a key press starts, by the keys held with it. */
export function modeOf(event: { ctrlKey: boolean; metaKey: boolean; altKey: boolean }): ComposerMode {
    if (event.altKey) {
        return "github"
    }

    return event.ctrlKey || event.metaKey ? "ask" : "note"
}

/** What the keys held right now would start, for what has no event of its own to read them from, such as a drag. */
export function heldMode(): ComposerMode {
    return held
}

/** Follows the keys for as long as a review is on screen. Returns what stops it. */
export function watchAskKey(): () => void {
    const follow = (event: KeyboardEvent | PointerEvent): void => setHeld(modeOf(event))
    const release = (): void => setHeld("note")

    window.addEventListener("keydown", follow)
    window.addEventListener("keyup", follow)
    // A key let go while another window had the keyboard is noticed when the pointer next moves here.
    window.addEventListener("pointermove", follow)
    window.addEventListener("blur", release)

    return () => {
        window.removeEventListener("keydown", follow)
        window.removeEventListener("keyup", follow)
        window.removeEventListener("pointermove", follow)
        window.removeEventListener("blur", release)
        release()
    }
}
