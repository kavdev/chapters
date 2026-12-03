import { useEffect, useRef, useState } from "react"

import type { CommitSummary } from "../../../shared/review"

import {
    canOverlay,
    describeStep,
    SCREEN_STAGE_LABELS,
    type ScreenPair,
    type ScreenStage,
    type ScreensState,
    type TakenScreens,
} from "../../../shared/screens"
import { copyText } from "../../copyText"
import { Dialog, DialogHeader, DialogTitle } from "../../Dialog"
import { ChevronLeftIcon, ChevronRightIcon, CopyIcon, ExpandIcon, ScreensIcon } from "../../icons"
import { Keys } from "../../Keys"
import { Markdown } from "../../Markdown"
import { formatElapsed, useElapsed } from "../../useElapsed"
import { useShortcuts } from "../../useShortcuts"

import { CompareModeSwitch, ScreenCompare, type CompareMode } from "./ScreenCompare"
import styles from "./ScreensPanel.module.css"

/** The stages a run works through once its turn has come, counted as its steps while it runs. */
const WORKING_STAGES: ScreenStage[] = (Object.keys(SCREEN_STAGE_LABELS) as ScreenStage[]).filter(
    (stage) => stage !== "waiting",
)

/**
 * The button that asks for a commit's screens, drawn as "Write guide" is: beside that one, alone in the screens'
 * band under a guide, or as "Try again" under a run that failed, as the guide's is.
 */
export function ScreensButton(props: { label?: string; onClick: () => void }) {
    return (
        <button
            type="button"
            className={styles.ask}
            title="Take the screens this commit changes, before and after it"
            onClick={props.onClick}
        >
            <ScreensIcon />
            {props.label ?? "Take screens"} <Keys>⇧S</Keys>
        </button>
    )
}

/**
 * What a run is doing, said quietly as the guide's "Writing the guide" is: which step of the run, what it does,
 * how long the run has taken, and the way to stop it. The steps take very different times, so they are counted
 * rather than drawn as a bar that would pass for how much is done. A run that waits for another chapter's has no
 * step and no time yet: its own start when its turn comes.
 */
function Progress(props: { stage: ScreenStage; startedAt: number; onCancel: () => void }) {
    const elapsed = useElapsed(props.startedAt)
    const isWaiting = props.stage === "waiting"

    return (
        <p className={styles.running} aria-live="polite">
            <ScreensIcon />
            <span>
                {!isWaiting && (
                    <span className={styles.step}>
                        Step {WORKING_STAGES.indexOf(props.stage) + 1} of {WORKING_STAGES.length}
                    </span>
                )}{" "}
                {SCREEN_STAGE_LABELS[props.stage]}{" "}
                <span className={styles.meta}>
                    {!isWaiting && `${elapsed} · `}
                    <button type="button" className={styles.quiet} onClick={props.onCancel}>
                        Stop
                    </button>
                </span>
            </span>
        </p>
    )
}

/** How long the band says "Copied" after a copy, as the Notes dialog does. */
const SAY_COPIED_FOR_MILLISECONDS = 2400

/**
 * A run that failed: why, and the way to try again. When one of the recipe's commands failed, the recipe needs
 * fixing, which is work for the reader's agent and not for the reader: the failure, the commit and the run's log
 * are copied for it, with the command that has it fix the recipe.
 */
function Failure(props: {
    state: Extract<ScreensState, { status: "failed" }>
    commit: CommitSummary
    onAsk: () => void
}) {
    const { state, commit } = props
    const earlierNote = state.earlier && " The screens below are from the last run that worked."
    const [outcome, setOutcome] = useState<string | null>(null)

    useEffect(() => {
        if (outcome === null) {
            return
        }

        const timer = window.setTimeout(() => setOutcome(null), SAY_COPIED_FOR_MILLISECONDS)

        return () => window.clearTimeout(timer)
    }, [outcome])

    function copyForAgent(logFile: string): void {
        const message =
            `/chapters recipe The screens run for ${commit.sha.slice(0, 7)} ("${commit.subject}") failed: ` +
            `${state.error} Its log is at ${logFile}.`
        setOutcome(copyText(message) ? "Copied" : "The clipboard could not be written to.")
    }

    return (
        <div>
            {state.missingRecipePath ? (
                <p className={styles.error}>
                    This repository has no screens recipe yet. Your agent writes one with <code>/chapters recipe</code>
                    , run in this repository.{earlierNote}
                </p>
            ) : (
                <p className={styles.error}>
                    The screens could not be taken. {state.error}
                    {earlierNote}
                </p>
            )}
            <p className={styles.retry}>
                <ScreensButton label="Try again" onClick={props.onAsk} />
                {state.logFile && (
                    <button
                        type="button"
                        className={styles.ask}
                        title="Copies the failure and where its log is, for your agent to fix the recipe."
                        onClick={() => state.logFile && copyForAgent(state.logFile)}
                    >
                        <CopyIcon />
                        Copy error details for your agent
                    </button>
                )}
                {outcome && (
                    <span className={styles.copied} role="status">
                        {outcome}
                    </span>
                )}
            </p>
        </div>
    )
}

/**
 * The way from one screen of a run to the next, which goes round: after the last comes the first. Each arrow names
 * its key in its tooltip, with what is held with it, where something is.
 */
function Pager(props: { position: number; count: number; onMove: (step: number) => void; keys?: string }) {
    return (
        <span className={styles.pager}>
            <button
                type="button"
                aria-label="The screen before"
                title={`The screen before (${props.keys ? `${props.keys} ` : ""}←)`}
                onClick={() => props.onMove(-1)}
            >
                <ChevronLeftIcon />
            </button>
            <span className={styles.count}>
                {props.position + 1} of {props.count}
            </span>
            <button
                type="button"
                aria-label="The screen after"
                title={`The screen after (${props.keys ? `${props.keys} ` : ""}→)`}
                onClick={() => props.onMove(1)}
            >
                <ChevronRightIcon />
            </button>
        </span>
    )
}

/** What a screen is: its name, the path it is at, the size it was taken at, and whether the commit changed it. */
function PairName(props: { pair: ScreenPair }) {
    const { pair } = props

    return (
        <>
            <span className={styles.pairTitle}>{pair.title}</span>
            <code className={styles.path}>{pair.path}</code>
            <span className={`${styles.tag} ${styles.viewport}`}>
                {pair.viewport === "phone" ? "Mobile" : "Desktop"}
            </span>
            {!pair.isChanged && <span className={`${styles.tag} ${styles.same}`}>No visible change</span>}
        </>
    )
}

/**
 * A run's screens, one at a time, so the band stays the height of one pair however many there are. The arrows go
 * to the others. The way of comparing them that was picked is kept from one screen to the next.
 */
function Pairs(props: { pairs: readonly ScreenPair[] }) {
    const { pairs } = props
    const [position, setPosition] = useState(0)
    const [mode, setMode] = useState<CompareMode>("twoUp")
    const [isOpened, setIsOpened] = useState(false)
    const shown = Math.min(position, pairs.length - 1)
    const pair = pairs[shown]

    const move = (step: number): void => setPosition((shown + step + pairs.length) % pairs.length)
    useShortcuts(pairs.length > 1 ? { "Shift+ArrowLeft": () => move(-1), "Shift+ArrowRight": () => move(1) } : {})
    if (!pair) {
        return null
    }

    return (
        <section className={`${styles.pair} ${pair.isChanged ? "" : styles.unchanged}`}>
            <header className={styles.pairHeader}>
                {pairs.length > 1 && <Pager position={shown} count={pairs.length} onMove={move} keys="Shift" />}
                <span className={styles.pairName}>
                    <PairName pair={pair} />
                </span>
                <span className={styles.pairTools}>
                    {canOverlay(pair) && <CompareModeSwitch mode={mode} onChange={setMode} />}
                    <button
                        type="button"
                        className={styles.expand}
                        aria-label="Show larger"
                        title="Show larger"
                        onClick={() => setIsOpened(true)}
                    >
                        <ExpandIcon />
                    </button>
                </span>
            </header>
            <Markdown text={pair.description} className={styles.description} />
            <div className={styles.pairCompare}>
                <ScreenCompare pair={pair} mode={mode} onOpen={() => setIsOpened(true)} />
            </div>
            {isOpened && (
                <PairDialog
                    pairs={pairs}
                    position={shown}
                    mode={mode}
                    onMove={move}
                    onChangeMode={setMode}
                    onClose={() => setIsOpened(false)}
                />
            )}
        </section>
    )
}

/**
 * One pair as large as the window allows, with what changed on it and how the screen is reached. It shows the same
 * screen the band does and moves the band along, so closing it leaves the band on the screen that was looked at last.
 *
 * Its words are all in its header, laid out as the band's: the arrows, the screen's name and the switch on one line,
 * and what changed with the steps under them. The screenshots below take the rest of the window and sit in its
 * middle, where the eye already is when one screen gives way to the next.
 */
function PairDialog(props: {
    pairs: readonly ScreenPair[]
    position: number
    mode: CompareMode
    onMove: (step: number) => void
    onChangeMode: (mode: CompareMode) => void
    onClose: () => void
}) {
    const dialog = useRef<HTMLDialogElement>(null)
    const pair = props.pairs[props.position]
    if (!pair) {
        return null
    }

    return (
        <Dialog
            ref={dialog}
            className={styles.pairDialog}
            startsOn="dialog"
            onClose={props.onClose}
            onKeyDown={(event) => {
                // Swipe's line and Onion's fader are range inputs, which take the arrows while they have the keyboard.
                if ((event.target as HTMLElement).tagName === "INPUT") {
                    return
                }

                if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                    event.preventDefault()
                    props.onMove(event.key === "ArrowLeft" ? -1 : 1)
                }
            }}
        >
            <DialogHeader className={styles.dialogHeader}>
                {props.pairs.length > 1 && (
                    <Pager position={props.position} count={props.pairs.length} onMove={props.onMove} />
                )}
                <DialogTitle className={styles.dialogTitle}>
                    <PairName pair={pair} />
                </DialogTitle>
                {canOverlay(pair) && (
                    <span className={styles.dialogSwitch}>
                        <CompareModeSwitch mode={props.mode} onChange={props.onChangeMode} />
                    </span>
                )}
            </DialogHeader>
            <div className={styles.dialogAbout}>
                <Markdown text={pair.description} className={styles.description} />
                <details className={styles.reach}>
                    <summary>How to get here</summary>
                    <ol>
                        <li>
                            Open <code>{pair.path}</code>
                            {pair.viewport === "phone" && " in a window the size of a phone"}
                        </li>
                        {pair.steps.map((step, position) => (
                            <li key={position}>
                                {describeStep(step).replace(/^./, (letter) => letter.toUpperCase())}
                            </li>
                        ))}
                    </ol>
                </details>
            </div>
            <div className={styles.dialogBody}>
                <ScreenCompare pair={pair} mode={props.mode} isLarge />
            </div>
        </Dialog>
    )
}

/** A finished run's screens, or its one sentence when the commit changes nothing that shows. */
function Taken(props: { taken: TakenScreens }) {
    const { taken } = props

    // The pairs say what changed one screen at a time, so the run's summary is shown only without them.
    return taken.screens.length === 0 ? (
        <Markdown text={taken.summary} className={styles.summary} />
    ) : (
        <Pairs pairs={taken.screens} />
    )
}

/**
 * Who chose the screens and at what cost, with the way to take them again. A commit that changes nothing visible has
 * no screens, so its line says who checked it.
 */
function Credits(props: { taken: TakenScreens; onAsk: () => void }) {
    const { taken } = props
    const time = taken.durationMilliseconds === null ? null : formatElapsed(taken.durationMilliseconds)

    return (
        <p className={styles.actions}>
            {taken.screens.length === 0 ? "Checked" : "Screens"} by {taken.writtenBy}
            {time !== null && ` · ${time}`}
            {taken.costUsd !== null && ` · $${taken.costUsd.toFixed(2)} of usage`}
            {" · "}
            <button type="button" title="Take the screens again (Shift+S)" onClick={props.onAsk}>
                Retake
            </button>
        </p>
    )
}

/**
 * The open commit's screens: the app's pages as they look without the commit and with it, as a band under the
 * guide in the commit's header. A commit nobody asked screens for has its button here only when `isAskedHere`,
 * which is when a guide fills the guide's foot. Otherwise the button sits beside "Write guide" and the band is
 * left out.
 *
 * Screens taken earlier stay in the band while a new run for the commit waits and goes on, and after one that
 * failed, under what that run has to say.
 */
export function ScreensPanel(props: {
    commit: CommitSummary
    screensState: ScreensState | undefined
    isAskedHere: boolean
    onAsk: () => void
    onCancel: () => void
}) {
    const { screensState } = props
    if (!screensState) {
        return props.isAskedHere ? (
            <aside className={`${styles.screens} ${styles.empty}`}>
                <ScreensButton onClick={props.onAsk} />
            </aside>
        ) : null
    }

    const taken = screensState.status === "ready" ? screensState : screensState.earlier

    return (
        <aside className={styles.screens}>
            {screensState.status === "running" && (
                <Progress stage={screensState.stage} startedAt={screensState.startedAt} onCancel={props.onCancel} />
            )}
            {screensState.status === "failed" && (
                <Failure state={screensState} commit={props.commit} onAsk={props.onAsk} />
            )}
            {taken && (
                <div className={screensState.status === "ready" ? undefined : styles.earlier}>
                    <Taken taken={taken} />
                </div>
            )}
            {screensState.status === "ready" && <Credits taken={screensState} onAsk={props.onAsk} />}
        </aside>
    )
}
