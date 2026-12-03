import { existsSync } from "node:fs"
import { parseArgs } from "node:util"

import { resolveRepository } from "../server/git/repository"
import { checkRecipe } from "../server/screens/check"
import { recipeFile } from "../server/screens/files"
import { repositoryNameOf } from "../server/screens/recipe"

const USAGE = "Usage: chapters screens recipe | check [--path <path>]"

/** The commands for a repository's screens recipe, run from inside that repository. */
export async function screens(action: string | undefined, args: string[]): Promise<void> {
    switch (action) {
        case "recipe":
            return recipe()
        case "check":
            return check(args)
        default:
            console.log(USAGE)
            process.exitCode = 1
    }
}

/** Says where the recipe of the repository this is run in goes, and whether one is there. */
async function recipe(): Promise<void> {
    const { gitDirectory } = await resolveRepository(process.cwd())
    const path = recipeFile(await repositoryNameOf(gitDirectory))

    console.log(`Recipe:  ${path}`)
    console.log(existsSync(path) ? "It is written." : "It is not written yet.")
}

/**
 * Tries the recipe without Claude and says what happened. Ctrl+C stops it the way "Stop" stops a run: the app is
 * stopped, the teardown runs and the checkout is removed before the command ends.
 */
async function check(args: string[]): Promise<void> {
    const { values } = parseArgs({ args, options: { path: { type: "string" } } })
    const controller = new AbortController()
    const stop = (): void => controller.abort(new Error("The check was stopped."))
    process.once("SIGINT", stop)
    process.once("SIGTERM", stop)

    await checkRecipe({
        directory: process.cwd(),
        path: values.path,
        report: (line) => console.log(line),
        signal: controller.signal,
    })
}
