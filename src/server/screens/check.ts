import { randomUUID } from "node:crypto"
import { mkdir } from "node:fs/promises"
import { join } from "node:path"

import { resolveRepository } from "../git/repository"
import { runGitInCheckout } from "../git/run"

import { readLogTail, type Side } from "./app"
import { captureScreens, checkBrowser } from "./capture"
import { withAppCheckout, type AppCheckout } from "./checkout"
import { imageName, recipeFile, runDirectory } from "./files"
import { readRecipe, repositoryNameOf, type Recipe } from "./recipe"
import type { PlannedScreen } from "./steps"

/**
 * Tries a repository's recipe the way a screens run uses it, without Claude: the app is started at the checked-out
 * commit and then at its parent, in a checkout of its own, signed in to, and one page of it is taken as a
 * screenshot on each side. It is how a recipe is proven before a run spends usage on it.
 *
 * Each step is told to `report` as it happens. It throws what went wrong, with the end of the app's log. The
 * screenshots and the log stay in the check's directory, for whoever wrote the recipe to look at.
 */
export async function checkRecipe(options: {
    /** A directory in the repository, in any of its worktrees. Its HEAD is the commit the app is started at. */
    directory: string
    /** The page to take. The recipe's ready path when not given. */
    path?: string
    report: (line: string) => void
    signal: AbortSignal
}): Promise<void> {
    const { report, signal } = options
    const { gitDirectory, checkoutPath } = await resolveRepository(options.directory)
    const repositoryName = await repositoryNameOf(gitDirectory)
    const reading = await readRecipe(repositoryName)
    if (reading.status === "missing") {
        throw new Error(`There is no screens recipe for ${repositoryName} yet. It goes at ${reading.path}.`)
    }
    const { recipe } = reading
    await checkBrowser()

    const head = await revisionIn(checkoutPath, "HEAD")
    const parent = await revisionIn(checkoutPath, "HEAD^")
    if (head === null) {
        throw new Error(`${checkoutPath} has no commit checked out to start the app at.`)
    }

    const runId = randomUUID()
    await mkdir(runDirectory(runId), { recursive: true })
    report(`Recipe:  ${recipeFile(repositoryName)}`)
    report(`Files:   ${runDirectory(runId)}`)
    report("")

    const screen: PlannedScreen = {
        title: "The recipe's check",
        description: "",
        path: options.path ?? recipe.ready.path,
        viewport: "desktop",
        steps: [],
        capture: { selector: null, fullPage: false },
    }
    const check = { runId, recipe, screen, report, signal }
    const cleanupProblems: string[] = []
    try {
        await withAppCheckout(
            {
                gitDirectory,
                repositoryName,
                runId,
                recipe,
                revision: head,
                signal,
                onCleanupProblem: (problem) => cleanupProblems.push(problem),
            },
            async (app) => {
                await checkSide(app, "after", head, check)
                if (parent === null) {
                    report("The commit has no parent, so only one side was tried.")
                    return
                }

                await app.switchTo(parent)
                await checkSide(app, "before", parent, check)
            },
        )
    } catch (error) {
        const logTail = await readLogTail(runId)
        const message = error instanceof Error ? error.message : String(error)
        throw new Error(logTail ? `${message}\n\nThe end of app.log:\n${logTail}` : message)
    }

    if (cleanupProblems.length > 0) {
        const logTail = await readLogTail(runId)
        throw new Error([...cleanupProblems, ...(logTail ? ["", "The end of app.log:", logTail] : [])].join("\n"))
    }

    report(
        recipe.teardown
            ? "The recipe works: the app started and stopped on each side, and the teardown ran."
            : "The recipe works: the app started and stopped on each side.",
    )
    report(
        recipe.login
            ? "Look at the screenshots. They should show the app signed in, with nothing on it that changes by itself."
            : "Look at the screenshots. They should show the app, with nothing on it that changes by itself.",
    )
}

/** Starts the app on one side and takes the check's page there. */
async function checkSide(
    app: AppCheckout,
    side: Side,
    revision: string,
    check: {
        runId: string
        recipe: Recipe
        screen: PlannedScreen
        report: (line: string) => void
        signal: AbortSignal
    },
): Promise<void> {
    const { recipe, report, runId, screen } = check
    const name = side === "after" ? "the checked-out commit" : "its parent"
    report(`The app at ${name} (${revision.slice(0, 7)}, CHAPTERS_SIDE=${side})`)

    const startedAt = Date.now()
    const cookies = await app.start(side)
    const seconds = Math.max(1, Math.round((Date.now() - startedAt) / 1000))
    report(`  Answered on ${recipe.ready.path} after ${seconds === 1 ? "1 second" : `${seconds} seconds`}.`)
    if (recipe.login) {
        report(`  Signed in with ${cookies.length === 1 ? "1 cookie" : `${cookies.length} cookies`}.`)
    }

    const [shot] = await captureScreens([screen], { runId, side, baseUrl: app.baseUrl, cookies, recipe }, check.signal)
    if (shot === undefined || shot.status === "failed") {
        throw new Error(shot?.error ?? `Could not take a screenshot of ${screen.path}.`)
    }
    report(`  Screenshot of ${screen.path}: ${join(runDirectory(runId), imageName(1, side))}`)
    report("")
}

/** The SHA of a revision in a checkout, whose HEAD is its own, or null when there is no such commit. */
async function revisionIn(checkoutPath: string, revision: string): Promise<string | null> {
    const sha = await runGitInCheckout(checkoutPath, ["rev-parse", "--verify", "--quiet", `${revision}^{commit}`])
        .then((output) => output.trim())
        .catch(() => "")

    return sha === "" ? null : sha
}
