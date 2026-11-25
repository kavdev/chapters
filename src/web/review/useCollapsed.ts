import { useState } from "react"

/** What the reader has collapsed, by a key of its own. It lasts until the page is reloaded. */
const collapsed = new Set<string>()

/**
 * Whether something above or inside a diff is collapsed to its first line, and what collapses or opens it. The
 * choice is kept outside the component, so it holds while the reader moves between commits and comes back.
 */
export function useCollapsed(key: string): [isCollapsed: boolean, toggle: () => void] {
    const [isCollapsed, setIsCollapsed] = useState(() => collapsed.has(key))

    return [
        isCollapsed,
        () => {
            if (!collapsed.delete(key)) {
                collapsed.add(key)
            }
            setIsCollapsed(collapsed.has(key))
        },
    ]
}

/** What the reader has opened or folded of the things that start folded, by a key of its own. */
const opened = new Map<string, boolean>()

/**
 * Whether something that is folded to one line until it is opened, such as a note that was sent or a thread that
 * is resolved, is open, and what opens or folds it. Kept as `useCollapsed` keeps its choices: until the page is
 * reloaded, whatever commit is on screen in between. `startsOpen` is what it is before the reader has chosen.
 */
export function useOpened(key: string, startsOpen = false): [isOpen: boolean, setIsOpen: (isOpen: boolean) => void] {
    const [isOpen, setIsOpen] = useState(() => opened.get(key) ?? startsOpen)

    return [
        isOpen,
        (next) => {
            opened.set(key, next)
            setIsOpen(next)
        },
    ]
}
