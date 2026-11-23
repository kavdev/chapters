import styles from "./Chevron.module.css"

/**
 * The mark at the start of something that folds: it points right when folded and down when open.
 *
 * It is drawn, not typed. A "›" from the font sat a little high or low depending on the font beside it, and
 * turned about a point that was not its middle. This one is a box as tall as the line of text it starts, with
 * the mark in the middle of it, so it lines up with the first line whatever its neighbours are. The box holds
 * an unseen character so that it has a baseline like the words beside it, which is what a row that lines its
 * parts up by their baselines goes by.
 */
export function Chevron(props: {
    isOpen: boolean
    /** Takes the color of the text around it instead of the page's muted gray. */
    inheritsColor?: boolean
}) {
    return (
        <span className={`${styles.chevron} ${props.inheritsColor ? styles.inherits : ""}`} aria-hidden="true">
            {"​"}
            <svg
                className={props.isOpen ? styles.open : ""}
                viewBox="0 0 12 12"
                width="12"
                height="12"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
            >
                <path d="M4.5 2.5 8 6 4.5 9.5" />
            </svg>
        </span>
    )
}
