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
