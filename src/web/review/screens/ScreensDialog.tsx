import { useRef, useState } from "react"

import type { CommitSummary, GuideEffort, GuideModel, ReadyReviewSnapshot, Settings } from "../../../shared/review"
import type { ScreensState } from "../../../shared/screens"
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "../../Dialog"
import { ScreensIcon } from "../../icons"
import { Keys } from "../../Keys"
import guideStyles from "../guides/GuideDialog.module.css"
import { ModelPicker } from "../guides/ModelPicker"

type ScreensDialogProps = {
    snapshot: ReadyReviewSnapshot
    /** The screens of each chapter they were asked for, by change key. */
    screensStates: Record<string, ScreensState>
    /** The chapters ticked when the dialog opens, by change key. */
    initialSelection: readonly string[]
    /** Holds the model and effort used last for screens, which the dialog opens on. */
    settings: Settings
    onStart: (changeKeys: string[], model: GuideModel, effort: GuideEffort) => void
    onClose: () => void
}

/** Where a chapter's screens stand, in a few words for its card. */
function describeScreens(state: ScreensState | undefined): string {
    switch (state?.status) {
        case "ready":
            if (state.screens.length === 0) {
                return "Changes nothing a user sees"
            }

            return state.screens.length === 1
                ? `Has 1 screen by ${state.writtenBy}`
                : `Has ${state.screens.length} screens by ${state.writtenBy}`
        case "running":
            return state.stage === "waiting" ? "Waiting for another chapter's screens" : "Its screens are being taken"
        case "failed":
            return state.earlier
                ? "The last attempt failed, and its earlier screens are kept"
                : "The last attempt failed"
        default:
            return "No screens yet"
    }
}

/**
 * Asks before screens are taken, because a run starts the app twice and spends usage while Claude finds the
 * screens. It says what screens are, lists every chapter with a checkbox and where its screens stand, and lets the
 * model be picked, opening on the one used for screens last. It is laid out as the guide dialog is, and opens with
 * the chapter it was asked for ticked, or with the chapters that have no screens when asked from the rail.
 */
export function ScreensDialog(props: ScreensDialogProps) {
    const { snapshot, screensStates } = props
    const dialog = useRef<HTMLDialogElement>(null)
    const [model, setModel] = useState(props.settings.screensModel)
    const [effort, setEffort] = useState(props.settings.screensEffort)
    const [selection, setSelection] = useState(() => new Set(props.initialSelection))

    const isBeingTaken = (commit: CommitSummary): boolean => screensStates[commit.changeKey]?.status === "running"
    const hasScreens = (commit: CommitSummary): boolean => {
        const state = screensStates[commit.changeKey]

        return state?.status === "ready" || (state?.status === "failed" && state.earlier !== null)
    }
    const selectable = snapshot.commits.filter((commit) => !isBeingTaken(commit))
    const chosen = selectable.filter((commit) => selection.has(commit.changeKey))
    const replaced = chosen.filter(hasScreens).length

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

    // What screens in this review have cost so far, as in the guide dialog. A chapter being taken again still has
    // its earlier run's cost.
    const costs = snapshot.commits.flatMap((commit) => {
        const state = screensStates[commit.changeKey]
        const taken = state?.status === "ready" ? state : (state?.earlier ?? null)

        return taken !== null && taken.costUsd !== null ? [taken.costUsd] : []
    })
    const averageCost = costs.length === 0 ? null : costs.reduce((sum, cost) => sum + cost, 0) / costs.length

    const confirmLabel = `Take screens (${chosen.length})`

    function start(): void {
        if (chosen.length === 0) {
            return
        }

        props.onStart(
            chosen.map((commit) => commit.changeKey),
            model,
            effort,
        )
        dialog.current?.close()
    }

    return (
        <Dialog
            ref={dialog}
            className={guideStyles.dialog}
            onClose={props.onClose}
            onKeyDown={(event) => {
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                    event.preventDefault()
                    start()
                }
            }}
        >
            <DialogHeader>
                <DialogTitle>Take screens</DialogTitle>
            </DialogHeader>

            <p className={guideStyles.about}>
                Screens show how a chapter changes the app: the same pages on the chapter and before it. Claude reads
                the chapter and tries the app in a browser to choose them, so a chapter that changes the UI takes a few
                minutes. Chapters are taken one at a time, each in a checkout of its own, so your checkout and running
                servers are not touched.
            </p>

            <div className={guideStyles.listHeader}>
                <span className={guideStyles.legend}>Chapters</span>
                <button type="button" onClick={() => selectOnly(selectable)}>
                    All
                </button>
                <button type="button" onClick={() => selectOnly(selectable.filter((commit) => !hasScreens(commit)))}>
                    Without screens
                </button>
                <button type="button" onClick={() => selectOnly([])}>
                    None
                </button>
            </div>
            <ul className={guideStyles.chapters}>
                {snapshot.commits.map((commit, position) => {
                    const isChecked = selection.has(commit.changeKey) && !isBeingTaken(commit)

                    return (
                        <li key={commit.sha}>
                            <label className={`${guideStyles.chapter} ${isChecked ? guideStyles.selected : ""}`}>
                                <input
                                    type="checkbox"
                                    checked={isChecked}
                                    disabled={isBeingTaken(commit)}
                                    onChange={() => toggle(commit.changeKey)}
                                />
                                <span className={guideStyles.chapterNumber}>{position + 1}</span>
                                <span className={guideStyles.chapterText}>
                                    <span className={guideStyles.chapterSubject}>{commit.subject}</span>
                                    <span className={guideStyles.chapterGuide}>
                                        {hasScreens(commit) && <ScreensIcon />}
                                        {describeScreens(screensStates[commit.changeKey])}
                                    </span>
                                </span>
                            </label>
                        </li>
                    )
                })}
            </ul>

            <p className={guideStyles.cost}>
                {replaced > 0 &&
                    (chosen.length === 1
                        ? "It replaces its screens, which stay until the new ones are ready. "
                        : `${replaced} of them ${replaced === 1 ? "replaces" : "replace"} screens taken before, which stay until the new ones are ready. `)}
                {averageCost !== null && `Screens here have cost about $${averageCost.toFixed(2)} of usage a chapter.`}
            </p>

            <DialogFooter className={guideStyles.footer}>
                <ModelPicker
                    model={model}
                    effort={effort}
                    title="Who finds the screens"
                    onChange={(pickedModel, pickedEffort) => {
                        setModel(pickedModel)
                        setEffort(pickedEffort)
                    }}
                />
                <button
                    type="button"
                    className={guideStyles.confirm}
                    autoFocus
                    disabled={chosen.length === 0}
                    onClick={start}
                >
                    {confirmLabel} <Keys>Ctrl ↵</Keys>
                </button>
            </DialogFooter>
        </Dialog>
    )
}
