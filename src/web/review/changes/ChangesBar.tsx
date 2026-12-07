import { useMutation } from "@tanstack/react-query"
import { useState, type ReactNode } from "react"

import type { ChangeState } from "../../../shared/change"
import { queryClient, trpc } from "../../api"
import { count } from "../../format"
import { GitHubMarkdown } from "../../GitHubMarkdown"
import { CheckIcon, SparkIcon } from "../../icons"
import { Spinner } from "../../Skeleton"
import noteStyles from "../notes/Notes.module.css"
import { describeRun } from "../notes/run"

import styles from "./ChangesBar.module.css"

type ChangesBarProps = {
    reviewId: string
    state: ChangeState
    /** True for a review of a pull request, whose changes are pushed. A local branch is moved by the reader. */
    isPullRequest: boolean
    /** Why Claude cannot be asked for changes right now, or null when it can. */
    startBlocker: string | null
    /** Opens the dialog that asks Claude to make changes. */
    onMakeChanges: () => void
    /** Opens the dialog that pushes the changes, or says how the branch is moved to them. */
    onPush: () => void
}

/** Who made the last run, how long it took and what it cost: "Opus 5.5 · High · 312s · $1.84". */
function describeChanges(state: ChangeState): string {
    return describeRun({ ...state, filesRead: 0, lookups: 0 })
}

/**
 * The changes Claude makes for the review's notes, as a bar across the top of the pane for as long as there are
 * any: while it makes them, and after that until they are pushed or discarded.
 *
 * - While Claude works, it says what Claude is doing, and can stop it.
 * - Once there are changes, it says that the review shows them and that they are not pushed, unfolds to what
 *   Claude says it did, and pushes or discards them. Discarding asks first, since it drops Claude's commits.
 * - A run that did not finish says why. What a run before it made is still there.
 */
export function ChangesBar(props: ChangesBarProps) {
    const { reviewId, state } = props
    const [isSummaryOpen, setIsSummaryOpen] = useState(false)
    const [isConfirmingDiscard, setIsConfirmingDiscard] = useState(false)
    const refresh = () => queryClient.invalidateQueries(trpc.changes.state.queryFilter({ reviewId }))
    const stop = useMutation(trpc.changes.stop.mutationOptions({ onSuccess: refresh }))
    const discard = useMutation(
        trpc.changes.discard.mutationOptions({
            onSuccess: () => {
                setIsConfirmingDiscard(false)
                void refresh()
            },
        }),
    )
    const hasChanges = state.resultSha !== null
    const failure = stop.error?.message ?? discard.error?.message ?? null

    const tryAgain = (
        <button
            type="button"
            className={styles.button}
            disabled={props.startBlocker !== null}
            title={props.startBlocker ?? "Opens the notes to act on, to ask Claude again."}
            onClick={props.onMakeChanges}
        >
            Try again…
        </button>
    )
    // Without changes there is nothing to lose, so the bar goes at one press.
    const dismiss = (label: string) => (
        <button
            type="button"
            className={styles.button}
            disabled={discard.isPending}
            onClick={() => discard.mutate({ reviewId })}
        >
            {label}
        </button>
    )
    const summaryToggle = state.summary && (
        <button
            type="button"
            className={noteStyles.link}
            aria-expanded={isSummaryOpen}
            onClick={() => setIsSummaryOpen(!isSummaryOpen)}
        >
            {isSummaryOpen ? "Hide what it did" : "What it did"}
        </button>
    )
    const pushAndDiscard = isConfirmingDiscard ? (
        <span className={styles.confirm} role="group" aria-label="Discard Claude's changes?">
            Discard Claude's commits? The notes wait to be acted on again.
            <button
                type="button"
                className={`${styles.button} ${styles.danger}`}
                disabled={discard.isPending}
                onClick={() => discard.mutate({ reviewId })}
            >
                Discard
            </button>
            <button type="button" className={styles.button} onClick={() => setIsConfirmingDiscard(false)}>
                Keep
            </button>
        </span>
    ) : (
        <>
            <button type="button" className={styles.button} onClick={() => setIsConfirmingDiscard(true)}>
                Discard…
            </button>
            <button
                type="button"
                className={`${styles.button} ${styles.primary}`}
                title={
                    props.isPullRequest
                        ? "Shows the commits a push would send to the pull request's branch, and asks before it pushes."
                        : "Shows the command that moves your branch to Claude's changes."
                }
                onClick={props.onPush}
            >
                {props.isPullRequest ? "Push…" : "Move the branch…"}
            </button>
        </>
    )

    let content: ReactNode
    if (state.status === "running") {
        content = (
            <>
                <span className={`${styles.standing} ${styles.claude}`} role="status">
                    <span className={noteStyles.working}>
                        <SparkIcon />
                    </span>
                    <span className={styles.words}>Claude is making the changes</span>
                    <span className={noteStyles.shimmer}>{state.activity ?? "Starting"}…</span>
                </span>
                <span className={styles.actions}>
                    <span className={styles.facts}>
                        {count(state.noteCount, "note", "notes")} · {state.writtenBy}
                    </span>
                    <button
                        type="button"
                        className={styles.button}
                        disabled={stop.isPending}
                        title="Stops Claude. What it changed in this run is dropped."
                        onClick={() => stop.mutate({ reviewId })}
                    >
                        Stop
                    </button>
                </span>
            </>
        )
    } else if (state.status === "pushed") {
        content = (
            <span className={styles.standing} role="status">
                <Spinner />
                <span className={styles.words}>Pushed.</span>
                <span className={styles.detail}>Waiting for GitHub to show the branch with the changes.</span>
            </span>
        )
    } else if (state.status === "failed") {
        content = (
            <>
                <span className={`${styles.standing} ${styles.failed}`} role="alert">
                    <span className={styles.words}>
                        {hasChanges ? "The last changes were not made." : "The changes were not made."}
                    </span>
                    <span className={styles.detail}>
                        {state.error}
                        {hasChanges && " The ones Claude made before are still here, and are not pushed."}
                    </span>
                </span>
                <span className={styles.actions}>
                    {tryAgain}
                    {hasChanges ? pushAndDiscard : dismiss("Dismiss")}
                </span>
            </>
        )
    } else if (hasChanges) {
        content = (
            <>
                <span className={`${styles.standing} ${styles.claude}`} role="status">
                    <SparkIcon />
                    <span className={styles.words}>You are reading Claude's changes.</span>
                    <span className={styles.detail}>They are not pushed.</span>
                    {summaryToggle}
                </span>
                <span className={styles.actions}>{pushAndDiscard}</span>
            </>
        )
    } else {
        content = (
            <>
                <span className={styles.standing} role="status">
                    <CheckIcon />
                    <span className={styles.words}>Claude made no commit.</span>
                    <span className={styles.detail}>What it says is under each note.</span>
                    {summaryToggle}
                </span>
                <span className={styles.actions}>{dismiss("Close")}</span>
            </>
        )
    }

    return (
        <div className={styles.bar}>
            <div className={styles.line}>{content}</div>
            {failure && (
                <p className={styles.failure} role="alert">
                    {failure}
                </p>
            )}
            {isSummaryOpen && state.summary && state.status !== "running" && (
                <div className={styles.summary}>
                    <GitHubMarkdown text={state.summary} />
                    <p className={styles.facts}>{describeChanges(state)}</p>
                </div>
            )}
        </div>
    )
}
