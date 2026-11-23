import { Fragment } from "react"

import styles from "./Keys.module.css"

/**
 * The signs for keys that have no letter, each as a drawing and with the name a screen reader says for it.
 *
 * They are drawn because the page's font does not have them: of these six, the Inter files the page loads hold
 * only the up and down arrows. Typed as characters, the others came from whatever font the machine fell back
 * on, each a little different in weight and height from the letters beside it.
 */
const SIGNS: Record<string, { name: string; path: string }> = {
    "⇧": { name: "Shift", path: "M6 1.5 1.75 6.25h2.5v4h3.5v-4h2.5z" },
    "↵": { name: "Enter", path: "M10 2.5v4A1.5 1.5 0 0 1 8.5 8h-6M5 5.25 2.25 8 5 10.75" },
    "←": { name: "Left", path: "M10 6H2M5.5 2.5 2 6l3.5 3.5" },
    "→": { name: "Right", path: "M2 6h8M6.5 2.5 10 6 6.5 9.5" },
    "↑": { name: "Up", path: "M6 10V2M2.5 5.5 6 2l3.5 3.5" },
    "↓": { name: "Down", path: "M6 2v8M2.5 6.5 6 10l3.5-3.5" },
}

/**
 * Keys to press, drawn as a small key: `<Keys>⇧C</Keys>`, `<Keys>Ctrl ↵</Keys>`. Letters and words are set as
 * they are written, and a sign from the list above is drawn in its place.
 */
export function Keys(props: { children: string }) {
    return (
        <kbd>
            {[...props.children].map((character, position) => {
                const sign = SIGNS[character]

                return sign ? (
                    <svg
                        // The characters of a key never change order, so their position tells them apart.
                        key={position}
                        className={styles.sign}
                        viewBox="0 0 12 12"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        role="img"
                        aria-label={sign.name}
                    >
                        <path d={sign.path} />
                    </svg>
                ) : (
                    <Fragment key={position}>{character}</Fragment>
                )
            })}
        </kbd>
    )
}
