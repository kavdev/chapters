import { useState, useSyncExternalStore } from "react"

import type { Settings } from "../shared/review"

/**
 * When the page is laid out for a phone: on a narrow screen or window, such as an editor's side panel, or on a
 * phone turned sideways, which is wide but short and has a finger for a pointer. Nothing is
 * taken away in this layout, only fitted to the width. The root carries `data-phone` meanwhile. The stylesheets go
 * by that attribute and the components by `useIsPhone`, so the two always agree.
 */
const PHONE_QUERY = "(max-width: 700px), (max-height: 500px) and (pointer: coarse)"

const media = window.matchMedia(PHONE_QUERY)

function markRoot(): void {
    document.documentElement.toggleAttribute("data-phone", media.matches)
}

markRoot()
media.addEventListener("change", markRoot)

function subscribe(onChange: () => void): () => void {
    media.addEventListener("change", onChange)

    return () => media.removeEventListener("change", onChange)
}

export function useIsPhone(): boolean {
    return useSyncExternalStore(subscribe, () => media.matches)
}

/**
 * Whether the screen is mainly worked with a finger. The phone layout also serves a narrow window on a computer,
 * which still has a keyboard, and the machine Chapters runs on at hand.
 */
export function isTouchScreen(): boolean {
    return window.matchMedia("(pointer: coarse)").matches
}

type DiffStyle = Settings["diffStyle"]

/** Where the phone keeps its diff layout. Only this browser has it: the desktop's layout is a setting of its own. */
const DIFF_STYLE_KEY = "chapters.phoneDiffStyle"

function readPhoneDiffStyle(): DiffStyle {
    try {
        return window.localStorage.getItem(DIFF_STYLE_KEY) === "split" ? "split" : "unified"
    } catch {
        return "unified"
    }
}

/**
 * The diff layout on a phone: one column unless the reader switches to two, as for a phone turned sideways. It is
 * kept in this browser, apart from the settings the desktop uses, so neither changes the other.
 */
export function usePhoneDiffStyle(): [DiffStyle, (diffStyle: DiffStyle) => void] {
    const [diffStyle, setDiffStyle] = useState(readPhoneDiffStyle)

    function change(next: DiffStyle): void {
        setDiffStyle(next)
        try {
            window.localStorage.setItem(DIFF_STYLE_KEY, next)
        } catch {
            // A browser that keeps nothing still switches, until the page is loaded again.
        }
    }

    return [diffStyle, change]
}
