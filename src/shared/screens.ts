// The types inferred from the schemas, handed on so that code which validates nothing never imports zod.
import type { Locator, Step } from "./screens.schema"

export type { Capture, Locator, ScreenShot, Step, ViewportName } from "./screens.schema"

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
