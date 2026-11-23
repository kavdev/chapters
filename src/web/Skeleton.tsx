import styles from "./Skeleton.module.css"

/** A turning ring in the middle of an otherwise empty area, with a line saying what is being waited for. */
export function LoadingArea(props: { children: string }) {
    return (
        <div className={styles.area} role="status">
            <span className={styles.spinner} role="img" aria-label="Loading" />
            {props.children}
        </div>
    )
}
