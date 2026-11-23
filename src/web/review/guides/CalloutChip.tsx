import type { Callout } from "../../../shared/review"
import { Markdown } from "../../Markdown"
import { PathText } from "../../PathText"

import styles from "./CalloutChip.module.css"
import { CALLOUT_LABELS } from "./CalloutNote"

/**
 * A guide's callout as a small chip in its level's color. Pointing at it, or tabbing to it, shows the callout in
 * full underneath. With `showTitle` the chip carries the callout's title and its file as well, for the row under
 * a guide's summary; without, it is just the level, for a file's header.
 */
export function CalloutChip(props: { callout: Callout; showTitle?: boolean; opensToLeft?: boolean }) {
    const { callout } = props
    // A chip near the right edge, as in a file's header, opens its text leftward so none of it is cut off.
    const direction = props.opensToLeft ? styles.opensToLeft : ""

    return (
        <span className={`${styles.chip} ${styles[callout.level]} ${direction}`} tabIndex={0}>
            <span className={styles.level}>{CALLOUT_LABELS[callout.level]}</span>
            {props.showTitle && <span className={styles.title}>{callout.title}</span>}

            <span className={styles.popover} role="tooltip">
                <strong className={styles.popoverTitle}>{callout.title}</strong>
                <Markdown text={callout.body} />
                {callout.path && <PathText path={callout.path} className={styles.path} />}
            </span>
        </span>
    )
}
