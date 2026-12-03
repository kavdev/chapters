import type { ReactNode } from "react"

import { shownGuideOf, type CommitGuide, type GuideState } from "../../../shared/review"
import { SparkIcon } from "../../icons"

import { Markdown } from "../../Markdown"
import { formatElapsed, useElapsed } from "../../useElapsed"

import { CalloutChip } from "./CalloutChip"
import styles from "./GuidePanel.module.css"

/**
 * The open commit's reading guide, drawn as the foot of the commit's header: its summary and callouts, and who
 * wrote it at what cost. A commit without a guide shows only the button that asks for one. Every such button opens the guide dialog, which is where the
 * model is picked and the request confirmed.
 *
 * A guide written before stays under the line that says a new one is being written, and under the failure of
 * one that could not be, until a new one is ready.
 *
 * While the foot holds only "Write guide" (or "Try again"), the button that asks for the commit's screens sits
 * beside it. Once there is a guide, written or being written, that button goes in the screens' own band instead.
 */
export function GuidePanel(props: {
    guideState: GuideState | undefined
    onAskForGuide: () => void
    /** The button that asks for the commit's screens, beside "Write guide". Left out where it is not wanted. */
    screensButton?: ReactNode
}) {
    const { guideState } = props
    const earlier = guideState?.status === "ready" ? null : shownGuideOf(guideState)

    if (guideState?.status === "running") {
        return (
            <aside className={styles.guide}>
                <GuideWriting startedAt={guideState.startedAt} />
                {earlier && <EarlierGuide guide={earlier.guide} />}
            </aside>
        )
    }

    if (guideState?.status === "ready") {
        // In minutes and seconds, as the clock counted while it was being written.
        const time = guideState.durationMilliseconds === null ? null : formatElapsed(guideState.durationMilliseconds)

        return (
            <aside className={styles.guide}>
                <GuideBody guide={guideState.guide} />
                <p className={styles.actions}>
                    Guide by {guideState.writtenBy}
                    {time !== null && ` · ${time}`}
                    {guideState.costUsd !== null && ` · $${guideState.costUsd.toFixed(2)} of usage`}
                    {" · "}
                    <button type="button" title="Have this guide written again (G)" onClick={props.onAskForGuide}>
                        Rewrite
                    </button>
                </p>
            </aside>
        )
    }

    return (
        <aside className={earlier ? styles.guide : `${styles.guide} ${styles.empty}`}>
            {guideState?.status === "failed" && (
                <p className={styles.error}>
                    The guide could not be written. {guideState.error}
                    {earlier && " The guide below is from the last run that worked."}
                </p>
            )}
            <p className={styles.buttons}>
                <button type="button" className={styles.write} onClick={props.onAskForGuide}>
                    <SparkIcon />
                    {guideState?.status === "failed" ? "Try again" : "Write guide"} <kbd>G</kbd>
                </button>
                {props.screensButton}
            </p>
            {earlier && <EarlierGuide guide={earlier.guide} />}
        </aside>
    )
}

/** A guide's summary and callouts. */
function GuideBody(props: { guide: CommitGuide }) {
    const { guide } = props

    return (
        <>
            <Markdown text={guide.summary} className={styles.summary} />
            {guide.callouts.length > 0 && (
                <p className={styles.callouts}>
                    {guide.callouts.map((callout, position) => (
                        <CalloutChip key={position} callout={callout} showTitle />
                    ))}
                </p>
            )}
        </>
    )
}

/** The guide written before, under a run that is writing a new one or that failed to. */
function EarlierGuide(props: { guide: CommitGuide }) {
    return (
        <div className={styles.earlier}>
            <GuideBody guide={props.guide} />
        </div>
    )
}

/** A guide being written, with how long it has taken since it was asked for. */
function GuideWriting(props: { startedAt: number }) {
    const elapsed = useElapsed(props.startedAt)

    return (
        <span className={styles.writing}>
            <SparkIcon isMuted />
            <span>
                Writing the guide for this commit. It reads the code and the ticket, so it can take a few minutes.{" "}
                <span className={styles.elapsed}>{elapsed}</span>
            </span>
        </span>
    )
}
