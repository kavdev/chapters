import { useQuery } from "@tanstack/react-query"

import { trpc } from "./api"
import { formatDate, shortRef } from "./format"
import { Logomark, MessagePage } from "./MessagePage"
import styles from "./ReviewPicker.module.css"
import { LoadingArea } from "./Skeleton"

/** The list of reviews, shown when the page was opened without one. */
export function ReviewPicker() {
    const reviewsQuery = useQuery(trpc.reviews.list.queryOptions())

    if (reviewsQuery.error) {
        return (
            <MessagePage title="The reviews could not be loaded">
                <p>{reviewsQuery.error.message}</p>
            </MessagePage>
        )
    }
    if (!reviewsQuery.data) {
        return <LoadingArea>Loading the reviews…</LoadingArea>
    }

    return (
        <div className={styles.picker}>
            <Logomark />
            <h1>Reviews</h1>
            {reviewsQuery.data.length === 0 && (
                <p className={styles.notice}>
                    No reviews yet. Run <code>chapters open</code> in a repository to start one.
                </p>
            )}
            <ul>
                {reviewsQuery.data.map((review) => (
                    <li key={review.id}>
                        {/* A link, so a review opens in a new tab like any other, and the address names it. */}
                        <a href={`#review=${review.id}`}>
                            <span className={styles.title}>{review.title}</span>
                            <span className={styles.details}>
                                {shortRef(review.baseRef)} ← {shortRef(review.headRef)} · {review.repositoryPath} ·
                                opened {formatDate(review.openedAt)}
                            </span>
                        </a>
                    </li>
                ))}
            </ul>
        </div>
    )
}
