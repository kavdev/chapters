// The types inferred from the schemas, handed on so that code which validates nothing never imports zod.
import type { Locator, ScreenPair, ScreenShot, ScreenStage, Step } from "./screens.schema"

export type {
    Capture,
    Locator,
    ScreenPair,
    ScreenShot,
    ScreenStage,
    ScreensState,
    Step,
    TakenScreens,
    ViewportName,
} from "./screens.schema"

/** What each stage of a run is doing, as the page says it while the run goes on. */
export const SCREEN_STAGE_LABELS: Record<ScreenStage, string> = {
    waiting: "Waiting for another chapter's screens. Chapters are taken one at a time.",
    reading: "Claude is reading the commit for changes a user would see. If it finds none, the run ends here.",
    starting: "Starting the app on this commit, as the recipe says.",
    exploring:
        "Claude is trying the app in a browser to find the screens this commit changes. This step takes longest.",
    capturingAfter: "Taking those screens on this commit.",
    switching: "Restarting the app as it was before this commit.",
    capturingBefore: "Taking the same screens before this commit.",
}

/** A locator as a reader would say it: the button “Save”. */
export function describeLocator(target: Locator): string {
    if ("role" in target) {
        return `the ${target.role} “${target.name}”`
    }
    if ("text" in target) {
        return `the text “${target.text}”`
    }

    return `the element \`${target.selector}\``
}

/** A step as a reader would say it, for the list of how a screen is reached and for a step that failed. */
export function describeStep(step: Step): string {
    switch (step.action) {
        case "press":
            return `press ${step.key}`
        case "fill":
            return `fill ${describeLocator(step.target)} with “${step.value}”`
        case "scrollTo":
            return `scroll to ${describeLocator(step.target)}`
        case "waitFor":
            return `wait for ${describeLocator(step.target)}`
        default:
            return `${step.action} ${describeLocator(step.target)}`
    }
}

/** A side's screenshot, when it has one: taken to the last step, or where its steps stopped. */
export function screenshotOf(shot: ScreenShot): Extract<ScreenShot, { image: string }> | null {
    return shot.status === "failed" ? null : shot
}

/**
 * Whether a pair can be shown with one screenshot over the other, split by a line or faded. That compares nothing
 * unless both are there and the same size.
 */
export function canOverlay(pair: ScreenPair): boolean {
    const before = screenshotOf(pair.before)
    const after = screenshotOf(pair.after)

    return before !== null && after !== null && before.width === after.width && before.height === after.height
}
