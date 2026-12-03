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
