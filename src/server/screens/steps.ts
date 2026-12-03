import { z } from "zod"

import { describeLocator, describeStep } from "../../shared/screens"
import { captureSchema, stepSchema, viewportNameSchema, type Locator, type Step } from "../../shared/screens.schema"

/** A screen as Claude chose it: what it is, and how to get the page into that state from a fresh load. */
const plannedScreenSchema = z.object({
    title: z.string(),
    description: z.string(),
    path: z.string().regex(/^\//, "must start with /"),
    /** The size of browser the screen is taken at: the phone one only for a change to the phone layout. */
    viewport: viewportNameSchema,
    steps: z.array(stepSchema),
    capture: captureSchema,
})
export type PlannedScreen = z.infer<typeof plannedScreenSchema>

/** At most this many screens are taken, whatever Claude answers. Each costs two app starts' worth of patience. */
export const MAX_SCREENS = 6

/** Claude's answer: a summary for the reader and the screens to take on both sides. */
export const screensPlanSchema = z.object({
    summary: z.string(),
    screens: z.array(plannedScreenSchema).max(MAX_SCREENS),
})
export type ScreensPlan = z.infer<typeof screensPlanSchema>

/** The same shape as JSON Schema, which `--json-schema` takes. */
export const SCREENS_PLAN_JSON_SCHEMA = z.toJSONSchema(screensPlanSchema, { target: "draft-7" })

/**
 * The few ways of finding an element that a step uses. Playwright's `Page` has them all; tests pass a stand-in
 * that records what was asked for.
 */
export type LocatorSource<Found> = {
    getByRole: (role: never, options: { name: string }) => { first: () => Found }
    getByText: (text: string) => { first: () => Found }
    locator: (selector: string) => { first: () => Found }
}

/**
 * Finds the element a step means. When several match, the first is taken: a step was written against one side of
 * the commit, and on the other side the page may hold an extra match that would otherwise fail it.
 */
export function locate<Found>(page: LocatorSource<Found>, target: Locator): Found {
    if ("role" in target) {
        // Playwright types the role as a list of ARIA roles. Claude names them from the same list, and an unknown
        // role simply finds nothing, which fails the step with a message that says so.
        return page.getByRole(target.role as never, { name: target.name }).first()
    }
    if ("text" in target) {
        return page.getByText(target.text).first()
    }

    return page.locator(target.selector).first()
}

/**
 * Why a side's screenshot shows less than the screen's last step, as the reader is told under it. A step whose
 * element is not on the page is the usual case on the side without the commit, when the commit adds it.
 */
export function describeStop(position: number, step: Step, isMissing: boolean): string {
    if (isMissing && "target" in step) {
        return `Stopped before step ${position}: there is no ${describeLocator(step.target).replace(/^the /, "")} here.`
    }

    return `Stopped before step ${position}: could not ${describeStep(step)}.`
}

/**
 * Whether a screen counts as changed. Only two screenshots that were both taken to the last step and are the same byte
 * for byte count as unchanged; a side that failed or stopped short is something the reader should look at.
 */
export function isScreenChanged(before: Uint8Array | null, after: Uint8Array | null): boolean {
    return !(before !== null && after !== null && Buffer.from(before).equals(Buffer.from(after)))
}

/** The width and height a PNG file declares in its header, which always starts at the same place. */
export function pngSize(image: Uint8Array): { width: number; height: number } {
    const view = Buffer.from(image)

    return { width: view.readUInt32BE(16), height: view.readUInt32BE(20) }
}

/** CSS needed to hide the recipe's selectors on every page of a capture. */
export function hidingStyle(selectors: readonly string[]): string {
    return selectors.map((selector) => `${selector} { visibility: hidden !important; }`).join("\n")
}
