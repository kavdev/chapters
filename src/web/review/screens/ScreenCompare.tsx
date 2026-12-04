import { useState, type CSSProperties } from "react"

import { canOverlay, screenshotOf, type ScreenPair, type ScreenShot } from "../../../shared/screens"
import { ChevronsLeftRightIcon } from "../../icons"
import { runtime } from "../../runtime"

import styles from "./ScreenCompare.module.css"

/**
 * How a pair is shown: both screenshots next to each other, or one over the other, split by a line or faded into each
 * other.
 */
export type CompareMode = "twoUp" | "swipe" | "onion"

type TakenShot = NonNullable<ReturnType<typeof screenshotOf>>

/**
 * Where a screenshot is loaded from. The server gives a path from its root, and through the hub that root is the
 * machine's folder, so the path goes after the server's address rather than the hub's origin.
 */
function sourceOf(screenshot: TakenShot): string {
    return `${runtime.serverUrl}${screenshot.image}`
}

/** What the stylesheet sizes a screenshot by: its width in the browser, and how wide it is for its height. */
function sizeOf(screenshot: TakenShot): CSSProperties {
    return {
        "--natural-width": `${screenshot.width}px`,
        "--ratio": screenshot.width / screenshot.height,
    } as CSSProperties
}

/**
 * Whether a pair's screenshots go one above the other. Next to each other, each gets half the width, which makes a
 * toolbar or a table row too small to read; such a wide, short screenshot gets the whole width instead.
 */
function isStacked(pair: ScreenPair): boolean {
    return [screenshotOf(pair.before), screenshotOf(pair.after)].some(
        (screenshot) => screenshot !== null && screenshot.width >= 640 && screenshot.width >= screenshot.height * 3,
    )
}

/**
 * One side of a pair: its screenshot, with where it stopped when it stopped short, or why there is none. Its size is
 * set on the figure, so the two sides can be sized by their screenshots. A side without one is given the other's.
 */
function Shot(props: { shot: ScreenShot; label: string; size: CSSProperties | undefined; onOpen?: () => void }) {
    const { shot } = props

    return (
        <figure className={styles.side} style={props.size}>
            <figcaption className={styles.label}>{props.label}</figcaption>
            {shot.status === "failed" ? (
                <p className={styles.missing}>Not taken. {shot.error}</p>
            ) : (
                <>
                    <button type="button" className={styles.frame} title="Show larger" onClick={props.onOpen}>
                        <img src={sourceOf(shot)} width={shot.width} height={shot.height} alt={props.label} />
                    </button>
                    {shot.status === "stopped" && <p className={styles.stopped}>{shot.reason}</p>}
                </>
            )}
        </figure>
    )
}

/** Under a screenshot laid over the other: which of the two stopped short, and before which step. */
function StoppedNotes(props: { before: TakenShot; after: TakenShot }) {
    const sides = [
        { shot: props.before, label: "Before" },
        { shot: props.after, label: "After" },
    ]

    return sides.map(({ shot, label }) =>
        shot.status === "stopped" ? (
            <p key={label} className={styles.stopped}>
                {label}: {shot.reason}
            </p>
        ) : null,
    )
}

/**
 * The pair as one screenshot: the screen after the commit, with the screen before it laid over its left part. The
 * line sets where one ends and the other begins, by pointer or by keyboard, since it is a range input. Its two
 * arrowheads, which say it can be moved, point at it from outside the screenshot, so they cover none of it.
 */
function Swipe(props: { before: TakenShot; after: TakenShot }) {
    const [position, setPosition] = useState(50)
    const { before, after } = props

    return (
        <div className={styles.overlaid} style={sizeOf(after)}>
            <div className={styles.ends} aria-hidden="true">
                <span className={styles.label}>Before</span>
                <span className={styles.label}>After</span>
            </div>
            <div className={styles.swipe} style={{ "--position": `${position}%` } as CSSProperties}>
                <div className={styles.screens}>
                    <img src={sourceOf(after)} width={after.width} height={after.height} alt="After" />
                    <img
                        className={styles.cut}
                        src={sourceOf(before)}
                        width={before.width}
                        height={before.height}
                        alt="Before"
                    />
                </div>
                <span className={styles.line} aria-hidden="true" />
                <input
                    type="range"
                    min={0}
                    max={100}
                    value={position}
                    aria-label="How much of the screen before the commit to show"
                    onChange={(event) => setPosition(Number(event.target.value))}
                />
            </div>
            <StoppedNotes before={before} after={after} />
        </div>
    )
}

/**
 * The pair as one screenshot: the screen before the commit laid over the screen after it, as faint as the fader under
 * them says. The fader shows the screen whose end it is moved toward, and between the two, something that moved or
 * changed size shows as a ghost of where it was.
 */
function Onion(props: { before: TakenShot; after: TakenShot; onOpen?: () => void }) {
    const [fade, setFade] = useState(50)
    const { before, after } = props

    return (
        <div className={styles.overlaid} style={sizeOf(after)}>
            <button
                type="button"
                className={`${styles.frame} ${styles.onion}`}
                title="Show larger"
                onClick={props.onOpen}
            >
                <img src={sourceOf(after)} width={after.width} height={after.height} alt="After" />
                <img
                    className={styles.faded}
                    style={{ opacity: 1 - fade / 100 }}
                    src={sourceOf(before)}
                    width={before.width}
                    height={before.height}
                    alt="Before"
                />
            </button>
            <div className={styles.fader}>
                <span className={styles.label}>Before</span>
                <span className={styles.track} style={{ "--fraction": fade / 100 } as CSSProperties}>
                    <span className={styles.knob} aria-hidden="true">
                        <ChevronsLeftRightIcon />
                    </span>
                    <input
                        type="range"
                        min={0}
                        max={100}
                        value={fade}
                        aria-label="Fade from the screen before the commit to the one after it"
                        onChange={(event) => setFade(Number(event.target.value))}
                    />
                </span>
                <span className={styles.label}>After</span>
            </div>
            <StoppedNotes before={before} after={after} />
        </div>
    )
}

/**
 * A pair's two screenshots, next to each other or one over the other. Laying one over the other needs two screenshots
 * of one size, so any other pair always shows both, where a missing one says why.
 */
export function ScreenCompare(props: { pair: ScreenPair; mode: CompareMode; isLarge?: boolean; onOpen?: () => void }) {
    const { pair } = props
    const before = screenshotOf(pair.before)
    const after = screenshotOf(pair.after)
    const either = before ?? after
    const size = either ? sizeOf(either) : undefined
    const className = `${styles.compare} ${props.isLarge ? styles.large : ""} ${pair.viewport === "phone" ? styles.mobile : ""}`

    if (props.mode !== "twoUp" && canOverlay(pair) && before && after) {
        return (
            <div className={className}>
                {props.mode === "swipe" ? (
                    <Swipe before={before} after={after} />
                ) : (
                    <Onion before={before} after={after} onOpen={props.onOpen} />
                )}
            </div>
        )
    }

    return (
        <div className={`${className} ${styles.twoUp} ${isStacked(pair) ? styles.stacked : ""}`}>
            <Shot shot={pair.before} label="Before" size={before ? sizeOf(before) : size} onOpen={props.onOpen} />
            <Shot shot={pair.after} label="After" size={after ? sizeOf(after) : size} onOpen={props.onOpen} />
        </div>
    )
}

/** Switches between the three ways of showing a pair. */
export function CompareModeSwitch(props: { mode: CompareMode; onChange: (mode: CompareMode) => void }) {
    const modes: { mode: CompareMode; label: string }[] = [
        { mode: "twoUp", label: "Two-up" },
        { mode: "swipe", label: "Swipe" },
        { mode: "onion", label: "Onion" },
    ]

    return (
        <span className={styles.switch} role="group" aria-label="How to compare">
            {modes.map((option) => (
                <button
                    key={option.mode}
                    type="button"
                    aria-pressed={props.mode === option.mode}
                    onClick={() => props.onChange(option.mode)}
                >
                    {option.label}
                </button>
            ))}
        </span>
    )
}
