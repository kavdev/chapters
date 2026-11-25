import type { LayerState, StackLayers } from "../../../shared/stack"

import styles from "./StackMark.module.css"

const LAYER_WORDS: Record<LayerState, string> = {
    good: "landed or ready to land",
    waiting: "waiting on a review or a check",
    trouble: "something to fix first",
    none: "none",
}

/**
 * The mark of a GitHub stack: three layers, drawn from the top down as the pull requests above this one, this
 * one, and the ones below it. A layer is green when all of it has landed or is ready to, amber while a review
 * or a check is waited on, red when something has to be fixed first, and faint when no pull request is there.
 */
export function StackMark(props: { layers: StackLayers }) {
    const { above, here, below } = props.layers
    const label = `Above: ${LAYER_WORDS[above]}. This one: ${LAYER_WORDS[here]}. Below: ${LAYER_WORDS[below]}.`

    return (
        <svg className={styles.mark} viewBox="0 0 16 16" role="img" aria-label={label}>
            <title>{label}</title>
            <path className={styles[above]} d="M8 1.5 1.5 5 8 8.5 14.5 5Z" />
            <path className={styles[here]} d="M1.5 8.25 8 11.75l6.5-3.5" />
            <path className={styles[below]} d="M1.5 11.5 8 15l6.5-3.5" />
        </svg>
    )
}
