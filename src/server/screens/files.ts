import { join } from "node:path"

import { dataDirectory } from "../paths"

/**
 * Where the screens feature keeps its files. Each repository's recipe sits in a folder named after it, the files of
 * each run in `runs/<runId>`, and the checkouts runs start the app from in `checkouts/<runId>`.
 */
export function screensDirectory(): string {
    return join(dataDirectory(), "screens")
}

export function recipeDirectory(repositoryName: string): string {
    return join(screensDirectory(), repositoryName)
}

export function recipeFile(repositoryName: string): string {
    return join(recipeDirectory(repositoryName), "recipe.json")
}

export function runsDirectory(): string {
    return join(screensDirectory(), "runs")
}

/** A run's screenshots, the log of the app's commands, and the ids of the processes it started. */
export function runDirectory(runId: string): string {
    return join(runsDirectory(), runId)
}

/** The log of a run's recipe commands: each command as it starts, then what it printed. */
export function appLogFile(runId: string): string {
    return join(runDirectory(runId), "app.log")
}

export function checkoutsDirectory(): string {
    return join(screensDirectory(), "checkouts")
}

export function checkoutDirectory(runId: string): string {
    return join(checkoutsDirectory(), runId)
}

/** The name of a screenshot in its run's directory: `2-after.png` is the second screen with the commit. */
export function imageName(position: number, side: "before" | "after"): string {
    return `${position}-${side}.png`
}

/** Where the page loads a screenshot from. The HTTP server answers it with `SCREEN_IMAGE_PATH`. */
export function imageUrl(runId: string, name: string): string {
    return `/screens/${runId}/${name}`
}

/**
 * The address of a screenshot, which the HTTP server reads its run and name from. Both parts are matched exactly, so
 * no address can reach a file outside a run's directory.
 */
export const SCREEN_IMAGE_PATH =
    /^\/screens\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/(\d{1,2}-(?:before|after)\.png)$/
