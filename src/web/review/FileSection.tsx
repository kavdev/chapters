import type { FileDiffMetadata } from "@pierre/diffs"
import { FileDiff, type FileDiffOptions } from "@pierre/diffs/react"
import { useRef, type CSSProperties } from "react"

import type { Callout, FileChange } from "../../shared/review"
import type { FileReviewState } from "../../shared/reviewState"

import { Chevron } from "../Chevron"
import { PathText } from "../PathText"

import { CalloutChip } from "./guides/CalloutChip"
import { CalloutNote } from "./guides/CalloutNote"
import { splitPath } from "./fileRules"
import styles from "./FileSection.module.css"

const STATUS_LABELS: Record<FileChange["status"], string> = {
    added: "Added",
    modified: "Modified",
    deleted: "Deleted",
    renamed: "Renamed",
    copied: "Copied",
    typeChanged: "Type changed",
}

/**
 * About how high a file's diff will be, before it is drawn. A line is 20 pixels high. In two columns a change's
 * removed and added lines share rows, so the longer side counts; in one column they follow each other.
 *
 * A file that is added or deleted is its lines and nothing else. Any other has unchanged lines and fold bars
 * around its changes, which a dozen rows and a little more stand for.
 */
function estimatedHeightOf(file: FileChange, isSplit: boolean): number {
    const changedRows = isSplit ? Math.max(file.additions, file.deletions) : file.additions + file.deletions
    const isWholeFile = file.status === "added" || file.status === "deleted"

    return Math.min(20_000, isWholeFile ? 16 + changedRows * 20 : 60 + (changedRows + 12) * 20)
}

type FileSectionProps = {
    file: FileChange
    /** The parsed diff, or undefined while the patch loads or when git printed no text for this file. */
    diff: FileDiffMetadata | undefined
    diffOptions: FileDiffOptions<undefined, undefined>
    state: FileReviewState
    /** The guide's callouts about this file. */
    callouts: Callout[]
    /** Whether this is the file the keyboard acts on. It is marked by a bar at its left. */
    isCurrent: boolean
    onMakeCurrent: () => void
    isFolded: boolean
    /** Why the file starts folded when that isn't because it is reviewed, such as "Tests". */
    foldReason: string | null
    isPatchLoading: boolean
    /** How many commits of the review change this file. Above one, the header offers the file's story. */
    storyChapters: number
    onShowStory: () => void
    /** Opens what changed in the file since it was reviewed. Missing when the reviewed version isn't known. */
    onShowChanges: (() => void) | undefined
    onToggleFold: () => void
    onToggleReviewed: () => void
}

/** One file of the change: a header with its path, counts and Reviewed checkbox, and its diff underneath. */
export function FileSection(props: FileSectionProps) {
    const { file, state } = props
    const { directory, name } = splitPath(file.path)
    const estimatedHeight = estimatedHeightOf(file, props.diffOptions.diffStyle !== "unified")
    // Every callout is a chip in the header. A warning or a danger is also written out above the diff.
    const seriousCallouts = props.callouts.filter((callout) => callout.level !== "info")

    return (
        <section
            className={`${styles.section} ${props.isCurrent ? styles.current : ""}`}
            data-file-path={file.path}
            onPointerDown={props.onMakeCurrent}
        >
            <header className={styles.header}>
                <button
                    type="button"
                    className={styles.fold}
                    aria-expanded={!props.isFolded}
                    aria-label={props.isFolded ? `Unfold ${file.path}` : `Fold ${file.path}`}
                    onClick={props.onToggleFold}
                >
                    <Chevron isOpen={!props.isFolded} />
                    <span className={`${styles.status} ${styles[file.status]}`} title={STATUS_LABELS[file.status]}>
                        {STATUS_LABELS[file.status].charAt(0)}
                    </span>
                    <span className={styles.name}>{name}</span>
                    <PathText path={directory} className={styles.directory} />
                    {file.previousPath && (
                        <PathText path={`from ${file.previousPath}`} className={styles.previousPath} />
                    )}
                </button>

                {props.isFolded && props.foldReason && <span className={styles.foldReason}>{props.foldReason}</span>}
                {state === "changed" &&
                    (props.onShowChanges ? (
                        <button
                            type="button"
                            className={`${styles.changed} ${styles.changedButton}`}
                            title="Show what changed in this file since you reviewed it (D)"
                            onClick={props.onShowChanges}
                        >
                            Changed since you reviewed it
                        </button>
                    ) : (
                        <span className={styles.changed}>Changed since you reviewed it</span>
                    ))}
                {props.callouts.map((callout, position) => (
                    <CalloutChip key={position} callout={callout} opensToLeft />
                ))}
                {props.storyChapters > 1 && (
                    <button
                        type="button"
                        className={styles.story}
                        title="Follow this file through every commit that changes it (S)"
                        onClick={props.onShowStory}
                    >
                        Story · {props.storyChapters} chapters
                    </button>
                )}

                <span className={styles.counts}>
                    {file.additions > 0 && <span className={styles.additions}>+{file.additions}</span>}
                    {file.deletions > 0 && <span className={styles.deletions}>−{file.deletions}</span>}
                </span>

                <label className={styles.reviewed}>
                    <input type="checkbox" checked={state === "reviewed"} onChange={props.onToggleReviewed} />
                    Reviewed
                </label>
            </header>

            {!props.isFolded && seriousCallouts.length > 0 && (
                <div className={styles.callouts}>
                    {seriousCallouts.map((callout, position) => (
                        <CalloutNote key={position} callout={callout} />
                    ))}
                </div>
            )}
            {!props.isFolded && (
                <div
                    className={styles.body}
                    // About what the diff will take, for the scroll bar until the diff has been drawn.
                    style={{ "--estimated-height": `${estimatedHeight}px` } as CSSProperties}
                >
                    <FileBody
                        file={file}
                        diff={props.diff}
                        options={props.diffOptions}
                        isLoading={props.isPatchLoading}
                        loadingHeight={estimatedHeight}
                    />
                </div>
            )}
        </section>
    )
}

/**
 * How wide each bar of the placeholder is, in percent, so the bars read as lines of code of uneven length. A
 * placeholder taller than these has bars as far as a window is high and is empty below that.
 */
const PLACEHOLDER_BARS = [46, 68, 31, 57, 74, 22, 49, 63, 36, 71, 27, 54, 43, 66]
const MOST_BARS = 3 * PLACEHOLDER_BARS.length

function FileBody(props: {
    file: FileChange
    diff: FileDiffMetadata | undefined
    options: FileDiffOptions<undefined, undefined>
    isLoading: boolean
    /** How tall the placeholder is while the diff loads: about what the diff will take. */
    loadingHeight: number
}) {
    // A diff that was waited for comes in over a moment. One that was there at once, as on a commit opened
    // before, is drawn at once.
    const hasWaited = useRef(props.isLoading)

    if (props.file.isBinary) {
        return <p className={styles.note}>Binary file. There is no text to show.</p>
    }
    if (props.diff) {
        return (
            <div data-appears={hasWaited.current ? "inPlace" : undefined}>
                <FileDiff fileDiff={props.diff} options={props.options} />
            </div>
        )
    }
    if (props.isLoading) {
        // As tall as the diff is guessed to be, so the files under it move little when it lands.
        const count = Math.min(MOST_BARS, Math.max(1, Math.floor((props.loadingHeight - 16) / 20)))
        const bars = Array.from(
            { length: count },
            (_unused, position) => PLACEHOLDER_BARS[position % PLACEHOLDER_BARS.length],
        )

        return (
            <div className={styles.loading} style={{ height: props.loadingHeight }} role="status">
                <span className={styles.loadingWords}>Loading the diff…</span>
                {bars.map((width, position) => (
                    <span key={position} className={styles.loadingBar} style={{ width: `${width}%` }} />
                ))}
            </div>
        )
    }

    return <p className={styles.note}>No text changed in this file (a rename or a mode change).</p>
}
