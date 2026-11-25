import { useEffect, useRef } from "react"

/**
 * Keys to what they do. A key is written as the event reports it (`j`, `ArrowDown`, ` ` for the space bar), with
 * `Control+` in front for a Control or Command combination, written with the letter in lower case (`Control+m`)
 * and with `Shift+` after it when Shift is held too (`Control+Shift+m`). A combination with Alt is written the
 * same way (`Alt+m`, `Alt+Shift+m`), by the key's letter and not by the character Alt turns it into.
 *
 * Shift with a letter is that letter's capital (`C`), whatever Caps Lock makes the keyboard report. Shift with a
 * key that has a name is written out (`Shift+ArrowUp`), since the event reports the same name with and without
 * it.
 */
type Shortcuts = Record<string, () => void>

/**
 * Runs page-wide keyboard shortcuts. A key does nothing while the reader is typing in a field or while a dialog
 * is open, so a dialog's own keys and ordinary typing are never taken over.
 */
export function useShortcuts(shortcuts: Shortcuts): void {
    // The handlers close over the latest state. Reading them through a ref keeps one listener for the page's life.
    const latest = useRef(shortcuts)
    latest.current = shortcuts

    useEffect(() => {
        function run(event: KeyboardEvent): void {
            const target = event.target as HTMLElement | null
            const isTyping = target?.closest("input, textarea, select, [contenteditable]") !== null
            // An open menu has the keyboard too: a key pressed over it is not meant for the page under it.
            const isMenuOpen = document.querySelector('[aria-haspopup][aria-expanded="true"]') !== null
            if (isTyping || isMenuOpen || document.querySelector("dialog[open]")) {
                return
            }

            // With Alt, a key may report another character than its letter, so it is named by where it is.
            if (event.altKey) {
                const letter = /^Key([A-Z])$/.exec(event.code)?.[1]?.toLowerCase()
                const withAlt = letter ? latest.current[`Alt+${event.shiftKey ? "Shift+" : ""}${letter}`] : undefined
                if (withAlt && !event.ctrlKey && !event.metaKey) {
                    event.preventDefault()
                    withAlt()
                }

                return
            }

            // A letter's case is read from Shift alone. With Caps Lock on the keyboard reports the other case, and
            // the keys would stop working or do what their capitals do.
            const isLetter = /^[a-zA-Z]$/.test(event.key)
            const pressed = isLetter ? (event.shiftKey ? event.key.toUpperCase() : event.key.toLowerCase()) : event.key
            const plain = event.shiftKey && pressed.length > 1 ? `Shift+${pressed}` : pressed
            const combined = `Control+${event.shiftKey ? "Shift+" : ""}${event.key.toLowerCase()}`
            const key = event.ctrlKey || event.metaKey ? combined : plain
            const action = latest.current[key]
            if (action) {
                event.preventDefault()
                action()
            }
        }

        document.addEventListener("keydown", run)

        return () => document.removeEventListener("keydown", run)
    }, [])
}
