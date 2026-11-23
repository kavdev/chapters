import type { Callout } from "../../../shared/review"
import { Chevron } from "../../Chevron"
import { Markdown } from "../../Markdown"
import { useCollapsed } from "../useCollapsed"

import styles from "./CalloutNote.module.css"

/** What each level is called on the page. */
export const CALLOUT_LABELS: Record<Callout["level"], string> = { info: "Info", warning: "Warning", danger: "Danger" }

/**
 * A guide's callout in full, as a box above the file it is about. Only warnings and dangers are shown this way.
 * A note stays on its chip, where it is read on hover, so that a file is not buried under commentary.
 *
 * Its first line, the level and the title, collapses it to that line and opens it again.
 */
export function CalloutNote(props: { callout: Callout }) {
    const { callout } = props
    const [isCollapsed, toggle] = useCollapsed(`callout:${callout.path ?? ""}:${callout.title}`)

    return (
        <div className={`${styles.callout} ${styles[callout.level]}`}>
            <button type="button" className={styles.title} aria-expanded={!isCollapsed} onClick={toggle}>
                <Chevron isOpen={!isCollapsed} />
                <span className={styles.level}>{CALLOUT_LABELS[callout.level]}</span>
                <span className={styles.words}>{callout.title}</span>
            </button>
            {!isCollapsed && <Markdown text={callout.body} className={styles.body} />}
        </div>
    )
}
