import { useLayoutEffect, type RefObject } from "react"

/** How far a kept box stays from the sides of what scrolls it, so it never makes that scroll sideways. */
const MARGIN = 8

/** The left and right edges of the nearest box around `element` that clips or scrolls, or else of the window. */
function horizontalBounds(element: HTMLElement): { left: number; right: number } {
    for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
        if (getComputedStyle(ancestor).overflowX !== "visible") {
            const left = ancestor.getBoundingClientRect().left + ancestor.clientLeft

            return { left, right: left + ancestor.clientWidth }
        }
    }

    return { left: 0, right: document.documentElement.clientWidth }
}

/**
 * Keeps a menu or popover that hangs from a button inside the nearest box that scrolls or clips it, or else the
 * window. While it is open it starts where its stylesheet puts it and moves left as far as it must, never past
 * that box's left side. It is placed again whenever its size changes, as when what it lists arrives.
 */
export function useKeptInside(box: RefObject<HTMLElement | null>, isOpen: boolean): void {
    useLayoutEffect(() => {
        const element = box.current
        if (!isOpen || !element) {
            return
        }

        function place(kept: HTMLElement): void {
            kept.style.left = ""
            const bounds = horizontalBounds(kept)
            const rect = kept.getBoundingClientRect()
            const left = Math.max(bounds.left + MARGIN, Math.min(rect.left, bounds.right - MARGIN - rect.width))
            if (left !== rect.left) {
                kept.style.left = `${parseFloat(getComputedStyle(kept).left) + left - rect.left}px`
            }
        }

        place(element)
        const observer = new ResizeObserver(() => place(element))
        observer.observe(element)

        return () => observer.disconnect()
    }, [box, isOpen])
}
