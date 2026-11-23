import { useQuery } from "@tanstack/react-query"
import { useEffect, useState } from "react"

import { trpc } from "./api"
import styles from "./App.module.css"
import { shortRef } from "./format"
import { MessagePage } from "./MessagePage"
import { ReviewPicker } from "./ReviewPicker"
import { runtime } from "./runtime"
import { LoadingArea } from "./Skeleton"
import { useServerEvents } from "./useServerEvents"

export function App() {
    const [reviewId, setReviewId] = useState(runtime.reviewId)

    // The page starts out not connected and connects within a moment. Only a page that stays unconnected says
    // so, or every load would open with the warning for a blink.
    const [hasHadTimeToConnect, setHasHadTimeToConnect] = useState(false)
    useEffect(() => {
        const timer = window.setTimeout(() => setHasHadTimeToConnect(true), 2000)

        return () => window.clearTimeout(timer)
    }, [])
    const connection = useServerEvents()

    // In a browser tab the review is named in the URL, so following a link to another review switches to it.
    useEffect(() => {
        function followUrl(): void {
            const linked = new URLSearchParams(window.location.hash.slice(1)).get("review")
            if (linked) {
                setReviewId(linked)
            } else {
                // Back from a review to the address without one is back to the list of reviews.
                setReviewId(null)
            }
        }

        window.addEventListener("hashchange", followUrl)

        return () => window.removeEventListener("hashchange", followUrl)
    }, [])

    // Any request shows whether the server accepts this page; the settings are needed anyway.
    const access = useQuery(trpc.settings.read.queryOptions())
    if (access.error?.data?.code === "UNAUTHORIZED") {
        return (
            <MessagePage title="The Chapters server didn't accept this page">
                <p>
                    Open the review from a link that <code>chapters open</code> printed in the last day. It lets this
                    browser in.
                </p>
            </MessagePage>
        )
    }

    return (
        <div className={styles.app}>
            {connection.isOutdated && (
                <div className={styles.banner} role="status">
                    A newer build of Chapters is ready.
                    <button type="button" onClick={() => window.location.reload()}>
                        Reload
                    </button>
                </div>
            )}
            {!connection.isConnected && hasHadTimeToConnect && (
                <div className={`${styles.banner} ${styles.warning}`} role="status">
                    Not connected to the Chapters server. What you see may be out of date.
                </div>
            )}

            {reviewId ? <ReviewPage reviewId={reviewId} /> : <ReviewPicker />}
        </div>
    )
}

/** What a review's address shows: the review by its title, with what it compares. */
function ReviewPage(props: { reviewId: string }) {
    const reviewsQuery = useQuery(trpc.reviews.list.queryOptions())

    if (reviewsQuery.error) {
        return (
            <MessagePage title="This review could not be loaded">
                <p>{reviewsQuery.error.message}</p>
            </MessagePage>
        )
    }
    if (!reviewsQuery.data) {
        return <LoadingArea>Loading the review…</LoadingArea>
    }

    const review = reviewsQuery.data.find((candidate) => candidate.id === props.reviewId)
    if (!review) {
        return (
            <MessagePage title="This review is not here">
                <p>It may have been removed.</p>
            </MessagePage>
        )
    }

    return (
        <MessagePage title={review.title}>
            <p>
                {shortRef(review.baseRef)} ← {shortRef(review.headRef)} · {review.repositoryPath}
            </p>
        </MessagePage>
    )
}
