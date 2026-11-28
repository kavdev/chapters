import type { CSSProperties } from "react"

import type { CommitSummary, GuideState } from "../../shared/review"
import type { Progress } from "../../shared/reviewState"
import type { Ticket } from "../../shared/ticket"
import { ChevronDownIcon, ChevronUpIcon } from "../icons"

import styles from "./ChapterBar.module.css"
import { CommitMessage } from "./CommitMessage"
import { GuidePanel } from "./guides/GuidePanel"

/*
 * On a phone the toolbar is where the reader learns where they are and how much is left: the open chapter's
 * number with its files reviewed, a strip with a piece for every chapter, and, a tap away, the chapter's message
 * and guide.
 */

/** Past this many chapters a piece for each would be too thin to see, and the strip is one bar instead. */
const MOST_PIECES = 40

function isDone(progress: Progress): boolean {
    return progress.total > 0 && progress.reviewed === progress.total
}

/** The open chapter in the toolbar: its number, and its files reviewed. A tap shows its message and guide. */
export function ChapterTitle(props: {
    number: number
    count: number
    progress: Progress
    isOpen: boolean
    onToggle: () => void
}) {
    const { progress } = props

    return (
        <button type="button" className={styles.title} aria-expanded={props.isOpen} onClick={props.onToggle}>
            <span className={styles.titleLine}>
                Chapter {props.number} of {props.count}
                {props.isOpen ? <ChevronUpIcon /> : <ChevronDownIcon />}
            </span>
            <span className={styles.files}>
                {progress.total === 0
                    ? "No files"
                    : `${progress.reviewed} of ${progress.total} ${progress.total === 1 ? "file" : "files"} reviewed`}
                {progress.changed > 0 && ` · ${progress.changed} changed`}
            </span>
        </button>
    )
}

/**
 * A piece for each chapter, filled as its files are reviewed: green once all are, violet while some are, amber
 * when a file changed since it was reviewed. The open chapter's piece stands taller.
 */
export function ChapterStrip(props: { chapters: readonly Progress[]; openIndex: number; review: Progress }) {
    const done = props.chapters.filter(isDone).length
    const label = `${done} of ${props.chapters.length} chapters reviewed`
    const pieces =
        props.chapters.length > MOST_PIECES
            ? [{ progress: props.review, isOpen: false }]
            : props.chapters.map((progress, index) => ({ progress, isOpen: index === props.openIndex }))

    return (
        <div className={styles.strip} role="img" aria-label={label} title={label}>
            {pieces.map(({ progress, isOpen }, index) => {
                const tone = isDone(progress) ? styles.done : progress.changed > 0 ? styles.changed : styles.partial
                const share = progress.total === 0 ? 0 : progress.reviewed / progress.total

                return (
                    <span
                        key={index}
                        className={`${styles.piece} ${tone} ${isOpen ? styles.open : ""}`}
                        style={{ "--share": `${share * 100}%` } as CSSProperties}
                    />
                )
            })}
        </div>
    )
}

/**
 * The open chapter's message and guide, dropped down under the toolbar over the diff, so they can be read
 * without losing the place in it. The same header still sits at the top of the chapter. A tap beside it closes it.
 */
export function ChapterPanel(props: {
    commit: CommitSummary
    tickets: readonly Ticket[]
    guideState: GuideState | undefined
    chapters: readonly Progress[]
    review: Progress
    onAskForGuide: () => void
    onClose: () => void
}) {
    const done = props.chapters.filter(isDone).length

    return (
        <>
            <div className={styles.backdrop} onClick={props.onClose} />
            <div className={styles.panel} role="region" aria-label="This chapter" data-appears="below">
                <CommitMessage commit={props.commit} tickets={props.tickets} />
                <GuidePanel
                    guideState={props.guideState}
                    onAskForGuide={() => {
                        props.onClose()
                        props.onAskForGuide()
                    }}
                />
                <p className={styles.totals}>
                    Review: {done} of {props.chapters.length} chapters, {props.review.reviewed} of {props.review.total}{" "}
                    files reviewed
                </p>
            </div>
        </>
    )
}
