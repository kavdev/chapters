import styles from "./Skeleton.module.css"

/**
 * A placeholder in the shape of something that is still being read: a rounded bar with a light passing over it.
 * It holds the place of what will appear, so the page doesn't jump when it does.
 */
export function Skeleton(props: { width: number | string; height?: number }) {
    return <span className={styles.skeleton} style={{ width: props.width, height: props.height ?? 10 }} />
}

/** A small turning ring, for something that is being fetched while what is on screen stays usable. */
export function Spinner(props: { isLarge?: boolean }) {
    return (
        <span className={`${styles.spinner} ${props.isLarge ? styles.large : ""}`} role="img" aria-label="Loading" />
    )
}

/** A turning ring in the middle of an otherwise empty area, with a line saying what is being waited for. */
export function LoadingArea(props: { children: string }) {
    return (
        <div className={styles.area} role="status">
            <Spinner isLarge />
            {props.children}
        </div>
    )
}
