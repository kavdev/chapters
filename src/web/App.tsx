import { useMutation, useQuery } from "@tanstack/react-query"
import { useEffect, useState } from "react"

import { trpc } from "./api"
import styles from "./App.module.css"
import { LimitToasts } from "./LimitToasts"
import { MessagePage } from "./MessagePage"
import { ReviewScreen } from "./review/ReviewScreen"
import { ReviewPicker } from "./ReviewPicker"
import { runtime } from "./runtime"
import { useServerEvents } from "./useServerEvents"

/** A link that asks for a pull request's review to be opened: `#open=<number>&from=<a review of the repository>`. */
function readOpenRequest(): { number: number; fromReviewId: string } | null {
    const fragment = new URLSearchParams(window.location.hash.slice(1))
    const number = Number(fragment.get("open"))
    const fromReviewId = fragment.get("from")

    return Number.isInteger(number) && number > 0 && fromReviewId ? { number, fromReviewId } : null
}

/**
 * Opens the review of a pull request that is named only by its number, then shows it. The project view links to
 * pull requests this way, since most of them have no review yet and opening one takes a fetch from GitHub.
 */
function PullRequestOpener(props: { number: number; fromReviewId: string }) {
    const { mutate, error } = useMutation(
        trpc.reviews.openPullRequest.mutationOptions({
            // The address becomes the review's own, so a reload or a copied link leads to the review itself.
            onSuccess: (review) => window.location.replace(`#review=${review.id}`),
        }),
    )
    const { fromReviewId, number } = props
    useEffect(() => mutate({ reviewId: fromReviewId, number }), [mutate, fromReviewId, number])

    return (
        <MessagePage title={`Opening pull request #${props.number}`}>
            <p>{error ? `It could not be opened. ${error.message}` : "Fetching it from GitHub…"}</p>
        </MessagePage>
    )
}

export function App() {
    const [reviewId, setReviewId] = useState(runtime.reviewId)
    const [openRequest, setOpenRequest] = useState(readOpenRequest)
    // True once a link inside the page has led from one review to another, as a stack's pull requests do.
    const [hasFollowedLink, setHasFollowedLink] = useState(false)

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
            setOpenRequest(readOpenRequest())
            if (linked) {
                setReviewId(linked)
                setHasFollowedLink(true)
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

            {openRequest ? (
                <PullRequestOpener {...openRequest} />
            ) : reviewId ? (
                <ReviewScreen key={reviewId} reviewId={reviewId} wasLinkedTo={hasFollowedLink} />
            ) : (
                <ReviewPicker />
            )}

            <LimitToasts />
        </div>
    )
}
