import type { GuideState } from "../../../shared/review"
import { SparkIcon } from "../../icons"

import { Markdown } from "../../Markdown"

import { CalloutChip } from "./CalloutChip"
import styles from "./GuidePanel.module.css"

/**
 * The open commit's reading guide, drawn as the foot of the commit's header: its summary and callouts, and who
 * wrote it at what cost. A commit without a guide shows only the button that asks for one. Every such button opens the guide dialog, which is where the
 * model is picked and the request confirmed.
 */
export function GuidePanel(props: { guideState: GuideState | undefined; onAskForGuide: () => void }) {
    const { guideState } = props

    if (guideState?.status === "running") {
        return (
            <aside className={styles.guide}>
                <span className={styles.writing}>
                    <SparkIcon isMuted />
                    Writing the guide for this commit. It reads the code and the ticket, so it can take a few minutes.
                </span>
            </aside>
        )
    }

    if (guideState?.status === "ready") {
        const { guide } = guideState
        const seconds =
            guideState.durationMilliseconds === null ? null : Math.round(guideState.durationMilliseconds / 1000)

        return (
            <aside className={styles.guide}>
                <Markdown text={guide.summary} className={styles.summary} />
                {guide.callouts.length > 0 && (
                    <p className={styles.callouts}>
                        {guide.callouts.map((callout, position) => (
                            <CalloutChip key={position} callout={callout} showTitle />
                        ))}
                    </p>
                )}
                <p className={styles.actions}>
                    Guide by {guideState.writtenBy}
                    {seconds !== null && ` · ${seconds}s`}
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
        <aside className={`${styles.guide} ${styles.empty}`}>
            {guideState?.status === "failed" && (
                <p className={styles.error}>The guide could not be written. {guideState.error}</p>
            )}
            <button type="button" className={styles.write} onClick={props.onAskForGuide}>
                <SparkIcon />
                {guideState?.status === "failed" ? "Try again" : "Write guide"} <kbd>G</kbd>
            </button>
        </aside>
    )
}
