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
