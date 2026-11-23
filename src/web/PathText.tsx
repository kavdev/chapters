import styles from "./PathText.module.css"

/**
 * A path on one line that loses its beginning, not its end, when it doesn't fit: `…/ListFilters/DateFilterChip/`.
 * The end of a path is the part that tells files apart.
 *
 * The cut is moved to the start by laying the line out right to left. The path itself sits in a `bdi`, which
 * keeps it reading left to right, so its slashes and dots stay where they belong.
 */
export function PathText(props: { path: string; className?: string }) {
    return (
        <span className={`${styles.path} ${props.className ?? ""}`} title={props.path}>
            <bdi>{props.path}</bdi>
        </span>
    )
}
