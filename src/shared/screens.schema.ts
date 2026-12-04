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
    /**
     * Where the page loads the screenshot from: a path on this server, such as `/screens/<run>/2-after.png`. The page
     * puts it after the server's address, which through the hub includes the machine's folder.
     */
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

/** One screen of the app, taken the same way before and after the commit. */
const screenPairSchema = z.object({
    /** Two to six words naming the screen, such as "Job card, expanded". */
    title: z.string(),
    /** One short sentence on what looks different on this screen. */
    description: z.string(),
    /** The path that was opened, such as `/bk-service/jobs/Y10BQYk/`. */
    path: z.string(),
    viewport: viewportNameSchema.default("desktop"),
    /** What was done after the page loaded, kept so a reader can get to the same state by hand. */
    steps: z.array(stepSchema).default([]),
    capture: captureSchema.nullable().default(null),
    /** The app at the commit's parent. */
    before: screenShotSchema,
    /** The app at the commit. */
    after: screenShotSchema,
    /** False when both screenshots were taken to the last step and are the same byte for byte. */
    isChanged: z.boolean(),
})
export type ScreenPair = z.infer<typeof screenPairSchema>

/** What a run is doing, in the order it does it. A run waits while another commit's run goes on. */
export const SCREEN_STAGES = [
    "waiting",
    "reading",
    "starting",
    "exploring",
    "capturingAfter",
    "switching",
    "capturingBefore",
] as const
const screenStageSchema = z.enum(SCREEN_STAGES)
export type ScreenStage = z.infer<typeof screenStageSchema>

/** The screens a finished run took, and who chose them at what cost. */
export const takenScreensSchema = z.object({
    /** One sentence on how the commit changes what a user sees, or that it changes nothing visible. Shown only without screens. */
    summary: z.string(),
    /** In the order Claude chose. Empty when the commit changes nothing that shows on a screen. */
    screens: z.array(screenPairSchema),
    /** Who chose the screens, as shown to the reader: "Opus 5.5 · High". */
    writtenBy: z.string(),
    durationMilliseconds: z.number().nullable(),
    /** What Claude's part of the run would have cost at API prices, as Claude Code reports it. */
    costUsd: z.number().nullable(),
})
export type TakenScreens = z.infer<typeof takenScreensSchema>

export const screensStateSchema = z.discriminatedUnion("status", [
    z.object({
        status: z.literal("running"),
        stage: screenStageSchema,
        /** When the run started, in milliseconds since the epoch, so the page can show how long it has taken. */
        startedAt: z.number(),
        /** The screens taken before this run, which stay until its own are ready. */
        earlier: takenScreensSchema.nullable(),
    }),
    takenScreensSchema.extend({ status: z.literal("ready") }),
    z.object({
        status: z.literal("failed"),
        error: z.string(),
        /**
         * The run's log of the recipe's commands, when one of them failed: where the reader's agent finds out why,
         * to fix the recipe.
         */
        logFile: z.string().nullable(),
        /**
         * Set when the repository has no recipe yet: where the recipe file is expected, so the page can say where
         * to put it.
         */
        missingRecipePath: z.string().nullable(),
        /** The screens taken before the run that failed. */
        earlier: takenScreensSchema.nullable(),
    }),
])
export type ScreensState = z.infer<typeof screensStateSchema>
