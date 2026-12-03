import { mkdir, rm } from "node:fs/promises"

import { runGit, runGitInCheckout } from "../git/run"

import { AppProcesses, baseUrlOf, findFreePort, RecipeCommandError, type Side } from "./app"
import { checkoutDirectory, checkoutsDirectory } from "./files"
import { mainCheckoutOf, parseLoginCookies, type LoginCookie, type Recipe } from "./recipe"

/** How long the recipe's teardown may take. */
const TEARDOWN_TIMEOUT_MILLISECONDS = 5 * 60_000

/** The app of one run, in a checkout of its own. */
export type AppCheckout = {
    /** The directory the app runs from. */
    directory: string
    /** The address the app answers on, the same on both sides. */
    baseUrl: string
    /**
     * Runs the recipe's setup, starts the app and waits for it, then signs in. Returns the login cookies, if the
     * recipe has login.
     */
    start(side: Side): Promise<LoginCookie[]>
    /** Stops the app and moves the checkout to another revision. */
    switchTo(revision: string): Promise<void>
}

/**
 * Checks a revision out in a worktree of its own and hands it to `use`, which starts the app there. Whatever
 * happens in `use`, the app is stopped, the recipe's teardown runs and the checkout is removed. Each step of that
 * cleanup stands alone: one that fails is told to `onCleanupProblem`, and the next still runs.
 */
export async function withAppCheckout<Result>(
    options: {
        gitDirectory: string
        repositoryName: string
        runId: string
        recipe: Recipe
        revision: string
        signal: AbortSignal
        onCleanupProblem: (problem: string) => void
    },
    use: (app: AppCheckout) => Promise<Result>,
): Promise<Result> {
    const { gitDirectory, recipe, runId } = options
    await mkdir(checkoutsDirectory(), { recursive: true })
    const directory = checkoutDirectory(runId)
    await runGit(gitDirectory, ["worktree", "add", "--detach", directory, options.revision])

    const context = {
        runId,
        repositoryName: options.repositoryName,
        checkout: directory,
        mainCheckout: await mainCheckoutOf(gitDirectory),
        port: await findFreePort(),
    }
    const processes = new AppProcesses(context, options.signal)
    let lastSide: Side = "after"
    try {
        return await use({
            directory,
            baseUrl: baseUrlOf(context.port),
            async start(side) {
                lastSide = side
                if (recipe.setup) {
                    await processes.run("setup", recipe.setup, side)
                }
                await processes.start(recipe, side)
                if (!recipe.login) {
                    return []
                }

                try {
                    return parseLoginCookies(await processes.run("login", recipe.login, side, true))
                } catch (error) {
                    throw error instanceof RecipeCommandError
                        ? error
                        : new RecipeCommandError((error as Error).message)
                }
            },
            async switchTo(revision) {
                await processes.stopApp()
                // Forced, so files that setup changed at the first revision don't stop the switch.
                await runGitInCheckout(directory, ["checkout", "--force", "--detach", revision])
            },
        })
    } finally {
        await processes.stopAll().catch((error) => {
            options.onCleanupProblem(`Could not stop what the recipe's commands started. ${String(error)}`)
        })
        if (recipe.teardown) {
            // A separate signal: teardown runs after a cancel too, which is when it matters most.
            const cleanup = new AppProcesses(context, AbortSignal.timeout(TEARDOWN_TIMEOUT_MILLISECONDS))
            await cleanup.run("teardown", recipe.teardown, lastSide).catch((error) => {
                options.onCleanupProblem(`The recipe's teardown failed. ${String(error)}`)
            })
            await cleanup.stopAll()
        }
        await removeCheckout(directory).catch((error) => {
            options.onCleanupProblem(`Could not remove the checkout at ${directory}. ${String(error)}`)
        })
        await runGit(gitDirectory, ["worktree", "prune"]).catch(() => undefined)
    }
}

/**
 * Removes a run's checkout. Git removes the worktree and its entry in the repository; a directory git no longer
 * knows as a worktree is removed as plain files, and its stale entry is pruned afterwards.
 */
export async function removeCheckout(directory: string): Promise<void> {
    try {
        const gitDirectory = await runGitInCheckout(directory, [
            "rev-parse",
            "--path-format=absolute",
            "--git-common-dir",
        ])
        await runGit(gitDirectory.trim(), ["worktree", "remove", "--force", directory])
    } catch {
        await rm(directory, { recursive: true, force: true })
    }
}
