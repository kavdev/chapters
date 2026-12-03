import { useRef, useState } from "react"

import {
    shownGuideOf,
    type CommitSummary,
    type GuideEffort,
    type GuideModel,
    type GuideState,
    type ReadyReviewSnapshot,
    type Settings,
} from "../../../shared/review"
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "../../Dialog"
import { SparkIcon } from "../../icons"
import { Keys } from "../../Keys"

import styles from "./GuideDialog.module.css"
import { ModelPicker } from "./ModelPicker"

type GuideDialogProps = {
    snapshot: ReadyReviewSnapshot
    /** The guide state of each chapter that has one, by change key. */
    guideStates: Record<string, GuideState>
    /** The chapters ticked when the dialog opens, by change key. */
    initialSelection: readonly string[]
    /** Holds the model and effort used last, which the dialog opens on. */
    settings: Settings
    onWrite: (changeKeys: string[], model: GuideModel, effort: GuideEffort) => void
    onClose: () => void
}

/** Where a chapter's guide stands, in a few words for its card. */
function describeGuide(state: GuideState | undefined): string {
    switch (state?.status) {
        case "ready":
            return `Has a guide by ${state.writtenBy}`
        case "running":
            return "Its guide is being written"
        case "failed":
            return state.earlier ? "The last attempt failed, and its earlier guide is kept" : "The last attempt failed"
        default:
            return "No guide yet"
    }
}

/**
 * Asks before guides are written, because writing one spends usage. It says what a guide is, lists every chapter
 * with a checkbox and where its guide stands, and lets the model and effort be picked, opening on the ones used
 * last. It opens with the chapter it was asked for ticked, or with all of them when asked from the rail.
 *
 * A review can have many chapters. Their list is the only part that scrolls; the heading above it and the
 * buttons below it stay where they are.
 */
export function GuideDialog(props: GuideDialogProps) {
    const { snapshot, guideStates } = props
    const dialog = useRef<HTMLDialogElement>(null)
    const [model, setModel] = useState(props.settings.guideModel)
    const [effort, setEffort] = useState(props.settings.guideEffort)
    const [selection, setSelection] = useState(() => new Set(props.initialSelection))

    const isBeingWritten = (commit: CommitSummary): boolean => guideStates[commit.changeKey]?.status === "running"
    const hasGuide = (commit: CommitSummary): boolean => shownGuideOf(guideStates[commit.changeKey]) !== null
    const selectable = snapshot.commits.filter((commit) => !isBeingWritten(commit))
    const chosen = selectable.filter((commit) => selection.has(commit.changeKey))
    const replaced = chosen.filter(hasGuide).length

    function toggle(changeKey: string): void {
        setSelection((current) => {
            const next = new Set(current)
            if (next.has(changeKey)) {
                next.delete(changeKey)
            } else {
                next.add(changeKey)
            }

            return next
        })
    }

    function selectOnly(commits: readonly CommitSummary[]): void {
        setSelection(new Set(commits.map((commit) => commit.changeKey)))
    }

    // What guides in this review have cost so far, as the only honest hint at what the next ones will. A chapter
    // whose guide is being written again still has its earlier guide's cost.
    const costs = snapshot.commits.flatMap((commit) => {
        const written = shownGuideOf(guideStates[commit.changeKey])

        return written !== null && written.costUsd !== null ? [written.costUsd] : []
    })
    const averageCost = costs.length === 0 ? null : costs.reduce((sum, cost) => sum + cost, 0) / costs.length

    const confirmLabel = chosen.length === 1 ? "Write 1 guide" : `Write ${chosen.length} guides`

    function write(): void {
        if (chosen.length === 0) {
            return
        }

        props.onWrite(
            chosen.map((commit) => commit.changeKey),
            model,
            effort,
        )
        dialog.current?.close()
    }

    return (
        <Dialog
            ref={dialog}
            className={styles.dialog}
            onClose={props.onClose}
            onKeyDown={(event) => {
                // Ctrl+Enter starts from anywhere in the dialog, as it saves a note from anywhere in its box.
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                    event.preventDefault()
                    write()
                }
            }}
        >
            <DialogHeader>
                <DialogTitle>Write guides</DialogTitle>
            </DialogHeader>

            <p className={styles.about}>
                A guide groups a chapter's files and points out what needs a close look. The writer reads the code and
                the commit's ticket, so a chapter takes a minute or two.
            </p>

            <div className={styles.listHeader}>
                <span className={styles.legend}>Chapters</span>
                <button type="button" onClick={() => selectOnly(selectable)}>
                    All
                </button>
                <button type="button" onClick={() => selectOnly(selectable.filter((commit) => !hasGuide(commit)))}>
                    Without a guide
                </button>
                <button type="button" onClick={() => selectOnly([])}>
                    None
                </button>
            </div>
            <ul className={styles.chapters}>
                {snapshot.commits.map((commit, position) => {
                    const isChecked = selection.has(commit.changeKey) && !isBeingWritten(commit)

                    return (
                        <li key={commit.sha}>
                            <label className={`${styles.chapter} ${isChecked ? styles.selected : ""}`}>
                                <input
                                    type="checkbox"
                                    checked={isChecked}
                                    disabled={isBeingWritten(commit)}
                                    onChange={() => toggle(commit.changeKey)}
                                />
                                <span className={styles.chapterNumber}>{position + 1}</span>
                                <span className={styles.chapterText}>
                                    <span className={styles.chapterSubject}>{commit.subject}</span>
                                    <span className={styles.chapterGuide}>
                                        {hasGuide(commit) && <SparkIcon />}
                                        {describeGuide(guideStates[commit.changeKey])}
                                    </span>
                                </span>
                            </label>
                        </li>
                    )
                })}
            </ul>

            <p className={styles.cost}>
                {replaced > 0 &&
                    (chosen.length === 1
                        ? "It replaces its guide, which stays until the new one is ready. "
                        : replaced === 1
                          ? "1 of them replaces a guide written before, which stays until the new one is ready. "
                          : `${replaced} of them replace guides written before, which stay until the new ones are ready. `)}
                {averageCost !== null && `Guides here have cost about $${averageCost.toFixed(2)} of usage each.`}
            </p>

            <DialogFooter>
                <ModelPicker
                    model={model}
                    effort={effort}
                    onChange={(pickedModel, pickedEffort) => {
                        setModel(pickedModel)
                        setEffort(pickedEffort)
                    }}
                />
                <span className={styles.spacer} />
                <button type="button" className={styles.cancel} onClick={() => dialog.current?.close()}>
                    Cancel
                </button>
                <button
                    type="button"
                    className={styles.confirm}
                    autoFocus
                    disabled={chosen.length === 0}
                    onClick={write}
                >
                    {confirmLabel} <Keys>Ctrl ↵</Keys>
                </button>
            </DialogFooter>
        </Dialog>
    )
}
