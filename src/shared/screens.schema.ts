/**
 * The schemas of a commit's screens: the app's pages as they look with and without the commit, captured in a
 * browser. The page takes the types from `./screens` and never imports this file, which keeps zod out of what it
 * loads.
 */
import { z } from "zod"

/**
 * How a step finds an element. A role with its accessible name is preferred: it reads like what a user sees, and it
 * keeps working when markup and classes change between the two sides of a commit.
 */
export const locatorSchema = z.union([
    z.object({ role: z.string().min(1), name: z.string() }),
    z.object({ text: z.string().min(1) }),
    z.object({ selector: z.string().min(1) }),
])
export type Locator = z.infer<typeof locatorSchema>

/** One thing done on a page between opening it and taking its screenshot. */
export const stepSchema = z.discriminatedUnion("action", [
    z.object({ action: z.enum(["click", "hover", "scrollTo"]), target: locatorSchema }),
    z.object({ action: z.literal("fill"), target: locatorSchema, value: z.string() }),
    z.object({ action: z.literal("press"), key: z.string().min(1) }),
    z.object({ action: z.literal("waitFor"), target: locatorSchema }),
])
export type Step = z.infer<typeof stepSchema>

/** What the screenshot shows: one element, found by a selector, or the viewport (or the whole page) otherwise. */
export const captureSchema = z.object({ selector: z.string().min(1).nullable(), fullPage: z.boolean() })
export type Capture = z.infer<typeof captureSchema>

/** The sizes of browser a screen can be taken at. Claude picks one for each screen. */
export const VIEWPORT_NAMES = ["desktop", "phone"] as const
export const viewportNameSchema = z.enum(VIEWPORT_NAMES)
export type ViewportName = z.infer<typeof viewportNameSchema>

const screenshotFields = {
    /** Where the page loads the screenshot from: a path on this server, such as `/screens/<run>/2-after.png`. */
    image: z.string(),
    width: z.number(),
    height: z.number(),
}

/** One side of a pair: the screenshot, the screenshot of where its steps stopped, or why none could be taken. */
const screenShotSchema = z.discriminatedUnion("status", [
    z.object({ status: z.literal("captured"), ...screenshotFields }),
    z.object({
        /** A step could not be done on this side, as when the commit adds what it clicks. */
        status: z.literal("stopped"),
        ...screenshotFields,
        /** Which step stopped it and why, such as "Stopped before step 2: there is no button “Reschedule” here." */
        reason: z.string(),
    }),
    z.object({
        status: z.literal("failed"),
        /** What went wrong, such as "Could not open /jobs/42/." */
        error: z.string(),
    }),
])
export type ScreenShot = z.infer<typeof screenShotSchema>
