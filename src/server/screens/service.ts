import { randomUUID } from "node:crypto"
import { access, mkdir, readdir, readFile, rm } from "node:fs/promises"
import { join } from "node:path"

import { GUIDE_EFFORTS, GUIDE_MODELS, type CommitSummary } from "../../shared/review"
import type { ScreenPair, ScreensState, ScreenShot, ScreenStage, TakenScreens } from "../../shared/screens"
import { takenScreensSchema } from "../../shared/screens.schema"

import { inBatches } from "../batches"
import type { Database } from "../database"
import type { EventBus } from "../events"
import { emptyTree } from "../git/repository"
import { runGit } from "../git/run"

import { killLeftoverProcesses, RecipeCommandError, type Side } from "./app"
import { captureScreens, checkBrowser } from "./capture"
import { removeCheckout, withAppCheckout } from "./checkout"
import { exploreScreens, readForScreens, removeBrowserFiles, type ExploreOptions } from "./explore"
import { appLogFile, checkoutsDirectory, imageName, recipeFile, runDirectory } from "./files"
import { readRecipe, repositoryNameOf } from "./recipe"
import { isScreenChanged, type PlannedScreen } from "./steps"

/** A whole run, app starts included, is given up after this long. */
const RUN_TIMEOUT_MILLISECONDS = 45 * 60_000

export type ScreensOptions = ExploreOptions

export type ScreensService = ReturnType<typeof createScreensService>

/** Why a run stopped before its end, told apart from the failures of its own steps. */
class RunStopped extends Error {
    override name = "RunStopped"
}

/**
 * Takes a commit's screens: starts the app at the commit and at its parent, has Claude choose the screens the
 * commit changes, and takes each of them on both sides. Like a guide, the result belongs to the commit's change
 * key, so it is kept across a rebase.
 *
 * Runs are heavy, since each starts the app twice, so they go one at a time across the server, in the order they
 * were asked for. A commit's screens stay as they are while a new run for it waits and goes on, and are replaced
 * only when that run finishes.
 */
export function createScreensService(database: Database, events: EventBus) {
    /** The runs waiting or going on, by run id, each with what stops it. */
    const controllers = new Map<string, AbortController>()
    let queue: Promise<void> = Promise.resolve()

    /**
     * Updates the row a run is the attempt of. A run that was stopped, or whose commit was asked for again, is no
     * row's attempt any more, and what it has to say is dropped.
     */
    async function updateAttempt(runId: string, data: object): Promise<void> {
        await database.commitScreens.updateMany({ where: { attemptRunId: runId }, data })
        events.publish({ type: "screensChanged" })
    }

    async function execute(repositoryKey: string, commit: CommitSummary, runId: string, options: ScreensOptions) {
        const controller = controllers.get(runId)
        if (!controller || controller.signal.aborted) {
            controllers.delete(runId)
            return
        }

        const startedAt = Date.now()
        const timer = setTimeout(
            () =>
                controller.abort(
                    new RunStopped(`The run took longer than ${RUN_TIMEOUT_MILLISECONDS / 60_000} minutes.`),
                ),
            RUN_TIMEOUT_MILLISECONDS,
        )
        await updateAttempt(runId, { stage: "reading", startedAt: new Date(startedAt) })
        try {
            const result = await takeScreens({
                repositoryKey,
                commit,
                runId,
                options,
                signal: controller.signal,
                onStage: (stage) => updateAttempt(runId, { stage }),
            })
            await finish(runId, result, Date.now() - startedAt)
        } catch (error) {
            const reason = controller.signal.aborted ? controller.signal.reason : error
            await updateAttempt(runId, {
                status: "failed",
                stage: null,
                error: reason instanceof Error ? reason.message : String(reason),
                // Only a failed recipe command is the recipe's to fix, so only then is its log handed on.
                logFile: reason instanceof RecipeCommandError ? appLogFile(runId) : null,
                missingRecipePath: reason instanceof MissingRecipeError ? reason.path : null,
            })
        } finally {
            clearTimeout(timer)
            controllers.delete(runId)
            await removeUnusedRun(runId)
        }
    }

    /** Stores a finished run's screens in place of the commit's earlier ones, whose screenshots are then removed. */
    async function finish(runId: string, result: RunResult, durationMs: number): Promise<void> {
        const row = await database.commitScreens.findFirst({ where: { attemptRunId: runId } })
        if (!row) {
            return
        }

        await updateAttempt(runId, {
            status: "ready",
            stage: null,
            attemptRunId: null,
            attemptModel: null,
            runId,
            model: row.attemptModel,
            summary: result.summary,
            screens: JSON.stringify(result.screens),
            costUsd: result.costUsd,
            durationMs,
        })
        if (row.runId) {
            await rm(runDirectory(row.runId), { recursive: true, force: true })
        }
    }

    /** Removes a run's directory once no row names the run: after a stop, or when its commit was asked for again. */
    async function removeUnusedRun(runId: string): Promise<void> {
        const users = await database.commitScreens.count({ where: { OR: [{ runId }, { attemptRunId: runId }] } })
        if (users === 0) {
            await rm(runDirectory(runId), { recursive: true, force: true })
        }
    }

    return {
        /**
         * Tidies up after a server that stopped mid-run: a run left "running" will never finish, so it is marked
         * failed, what it started is stopped, and the checkouts it worked in are removed.
         */
        async recoverFromRestart(): Promise<void> {
            const running = await database.commitScreens.findMany({ where: { status: "running" } })
            for (const row of running) {
                if (row.attemptRunId) {
                    await killLeftoverProcesses(row.attemptRunId)
                }
            }
            await database.commitScreens.updateMany({
                where: { status: "running" },
                data: {
                    status: "failed",
                    stage: null,
                    error: "The server stopped while these screens were being taken.",
                },
            })

            for (const name of await readdir(checkoutsDirectory()).catch(() => [])) {
                await removeCheckout(join(checkoutsDirectory(), name))
            }
            for (const repositoryKey of new Set(running.map((row) => row.repositoryKey))) {
                await runGit(repositoryKey, ["worktree", "prune"]).catch(() => undefined)
            }
        },

        /**
         * Whether the repository has a recipe, so the page can say how to get one before a run is asked for. A
         * recipe that is there but wrong counts: the run says what is wrong with it.
         */
        async hasRecipe(repositoryKey: string): Promise<boolean> {
            return access(recipeFile(await repositoryNameOf(repositoryKey))).then(
                () => true,
                () => false,
            )
        },

        /** The screens state of each commit that has one, by change key. */
        async states(repositoryKey: string, changeKeys: readonly string[]): Promise<Record<string, ScreensState>> {
            const found = await Promise.all(
                inBatches(changeKeys).map((batch) =>
                    database.commitScreens.findMany({ where: { repositoryKey, changeKey: { in: batch } } }),
                ),
            )
            const states: Record<string, ScreensState> = {}

            for (const row of found.flat()) {
                const taken = takenScreensOf(row)
                if (row.status === "running") {
                    states[row.changeKey] = {
                        status: "running",
                        stage: (row.stage ?? "waiting") as ScreenStage,
                        startedAt: row.startedAt.getTime(),
                        earlier: taken,
                    }
                } else if (row.status === "ready") {
                    states[row.changeKey] = taken
                        ? { status: "ready", ...taken }
                        : failedState("The stored screens could not be read.")
                } else {
                    states[row.changeKey] = {
                        status: "failed",
                        error: row.error ?? "Unknown error.",
                        logFile: row.logFile,
                        missingRecipePath: row.missingRecipePath,
                        earlier: taken,
                    }
                }
            }

            return states
        },

        /**
         * Queues a run for a commit and returns at once. Pages follow it through `screensChanged` events. A commit
         * whose screens are being taken is left to that run. The commit's earlier screens stay until the new run
         * has its own.
         */
        async generate(repositoryKey: string, commit: CommitSummary, options: ScreensOptions): Promise<void> {
            const identity = { repositoryKey, changeKey: commit.changeKey }
            const existing = await database.commitScreens.findUnique({
                where: { repositoryKey_changeKey: identity },
            })
            if (existing?.status === "running") {
                return
            }
            if (existing?.attemptRunId) {
                // The attempt that failed last: its log was there to be read until now.
                await rm(runDirectory(existing.attemptRunId), { recursive: true, force: true })
            }

            const runId = randomUUID()
            const attempt = {
                status: "running",
                stage: "waiting",
                attemptRunId: runId,
                attemptModel: `${GUIDE_MODELS[options.model].label} · ${GUIDE_EFFORTS[options.effort]}`,
                startedAt: new Date(),
                error: null,
                logFile: null,
                missingRecipePath: null,
            }
            await database.commitScreens.upsert({
                where: { repositoryKey_changeKey: identity },
                create: { ...identity, ...attempt },
                update: attempt,
            })
            events.publish({ type: "screensChanged" })

            controllers.set(runId, new AbortController())
            // Not awaited: the request that asked for the screens should not wait for them.
            queue = queue.then(() => execute(repositoryKey, commit, runId, options))
        },

        /**
         * Stops a commit's run, whether it is waiting its turn or going on. The commit is left as it was before the
         * run was asked for: with its earlier screens, or with none. What the run started is cleaned up by the run.
         */
        async cancel(repositoryKey: string, changeKey: string): Promise<void> {
            const identity = { repositoryKey_changeKey: { repositoryKey, changeKey } }
            const row = await database.commitScreens.findUnique({ where: identity })
            if (row?.status !== "running") {
                return
            }

            if (row.screens === null) {
                await database.commitScreens.delete({ where: identity })
            } else {
                await database.commitScreens.update({
                    where: identity,
                    data: { status: "ready", stage: null, attemptRunId: null, attemptModel: null },
                })
            }
            events.publish({ type: "screensChanged" })
            if (row.attemptRunId) {
                controllers.get(row.attemptRunId)?.abort(new RunStopped("The run was stopped."))
            }
        },

        /**
         * Stops every run of these commits, waiting or going on, and leaves each commit as `cancel` does. Every run
         * is stopped before any row is changed, so the queue does not start a waiting run when the one before it
         * ends.
         */
        async cancelAll(repositoryKey: string, changeKeys: string[]): Promise<void> {
            const rows = await database.commitScreens.findMany({
                where: { repositoryKey, changeKey: { in: changeKeys }, status: "running" },
            })
            if (rows.length === 0) {
                return
            }

            for (const row of rows) {
                if (row.attemptRunId) {
                    controllers.get(row.attemptRunId)?.abort(new RunStopped("The run was stopped."))
                }
            }
            const ids = (withScreens: boolean) =>
                rows.filter((row) => (row.screens !== null) === withScreens).map((row) => row.id)
            await database.commitScreens.deleteMany({ where: { id: { in: ids(false) } } })
            await database.commitScreens.updateMany({
                where: { id: { in: ids(true) } },
                data: { status: "ready", stage: null, attemptRunId: null, attemptModel: null },
            })
            events.publish({ type: "screensChanged" })
        },
    }
}

/** The screens a row holds from its last finished run, or null when it has none that can be read. */
function takenScreensOf(row: {
    summary: string | null
    screens: string | null
    model: string | null
    durationMs: number | null
    costUsd: number | null
}): TakenScreens | null {
    if (row.screens === null) {
        return null
    }

    const parsed = takenScreensSchema.safeParse({
        summary: row.summary ?? "",
        screens: parseJson(row.screens),
        writtenBy: row.model ?? "",
        durationMilliseconds: row.durationMs,
        costUsd: row.costUsd,
    })

    return parsed.success ? parsed.data : null
}

class MissingRecipeError extends Error {
    override name = "MissingRecipeError"

    constructor(
        readonly path: string,
        repositoryName: string,
    ) {
        super(`There is no screens recipe for ${repositoryName} yet. Write one at ${path}.`)
    }
}

type RunResult = { summary: string; screens: ScreenPair[]; costUsd: number | null }

/**
 * One run from start to end. Claude first reads the patch, and a commit that changes nothing a user sees ends
 * there. Otherwise the app is started at the commit, Claude chooses and tries the screens, they are taken; then
 * the same checkout is moved to the parent and the screens are taken again. Whatever happens, the app is stopped,
 * the recipe's teardown runs and the checkout is removed.
 */
async function takeScreens(run: {
    repositoryKey: string
    commit: CommitSummary
    runId: string
    options: ScreensOptions
    signal: AbortSignal
    onStage: (stage: ScreenStage) => Promise<void>
}): Promise<RunResult> {
    const { repositoryKey, commit, runId, signal } = run
    const repositoryName = await repositoryNameOf(repositoryKey)
    const reading = await readRecipe(repositoryName)
    if (reading.status === "missing") {
        throw new MissingRecipeError(reading.path, repositoryName)
    }
    const recipe = reading.recipe
    await checkBrowser()

    await mkdir(runDirectory(runId), { recursive: true })
    const read = await readForScreens({
        gitDirectory: repositoryKey,
        commit,
        runId,
        recipe,
        settings: run.options,
        signal,
    })
    if (!read.changesScreens) {
        return { summary: read.summary, screens: [], costUsd: read.costUsd }
    }

    await run.onStage("starting")
    try {
        return await withAppCheckout(
            {
                gitDirectory: repositoryKey,
                repositoryName,
                runId,
                recipe,
                revision: commit.sha,
                signal,
                onCleanupProblem: (problem) => console.warn(`A screens run of ${repositoryName}: ${problem}`),
            },
            async (app) => {
                const { baseUrl } = app
                const afterCookies = await app.start("after")
                signal.throwIfAborted()

                await run.onStage("exploring")
                const explored = await exploreScreens({
                    gitDirectory: repositoryKey,
                    commit,
                    checkout: app.directory,
                    runId,
                    recipe,
                    baseUrl,
                    cookies: afterCookies,
                    settings: run.options,
                    signal,
                })
                const planned = explored.plan.screens
                const costUsd = sumOf(read.costUsd, explored.costUsd)

                await run.onStage("capturingAfter")
                const after = await captureScreens(
                    planned,
                    { runId, side: "after", baseUrl, cookies: afterCookies, recipe },
                    signal,
                )
                if (planned.length === 0) {
                    return { summary: explored.plan.summary, screens: [], costUsd }
                }

                await run.onStage("switching")
                let before: ScreenShot[]
                if (commit.parentRevision === (await emptyTree(repositoryKey))) {
                    before = planned.map(() => ({
                        status: "failed",
                        error: "The commit has no parent to compare with.",
                    }))
                } else {
                    await app.switchTo(commit.parentRevision)
                    const beforeCookies = await app.start("before")
                    await run.onStage("capturingBefore")
                    before = await captureScreens(
                        planned,
                        { runId, side: "before", baseUrl, cookies: beforeCookies, recipe },
                        signal,
                    )
                }

                return {
                    summary: explored.plan.summary,
                    screens: await pairScreens(runId, planned, before, after),
                    costUsd,
                }
            },
        )
    } finally {
        await removeBrowserFiles(runId)
    }
}

/** Two costs added up, where either may be unknown. Null when both are. */
function sumOf(first: number | null, second: number | null): number | null {
    return first === null && second === null ? null : (first ?? 0) + (second ?? 0)
}

/** Puts each screen's two screenshots together and tells whether they differ. */
async function pairScreens(
    runId: string,
    planned: readonly PlannedScreen[],
    before: readonly ScreenShot[],
    after: readonly ScreenShot[],
): Promise<ScreenPair[]> {
    return Promise.all(
        planned.map(async (screen, index) => {
            const position = index + 1
            const beforeShot = before[index] ?? failedShot()
            const afterShot = after[index] ?? failedShot()
            // Only a screenshot taken to the last step is compared. One that stopped short shows another state.
            const [beforeImage, afterImage] = await Promise.all([
                readImage(runId, position, "before", beforeShot),
                readImage(runId, position, "after", afterShot),
            ])

            return {
                title: screen.title,
                description: screen.description,
                path: screen.path,
                viewport: screen.viewport,
                steps: screen.steps,
                capture: screen.capture,
                before: beforeShot,
                after: afterShot,
                isChanged: isScreenChanged(beforeImage, afterImage),
            }
        }),
    )
}

function readImage(runId: string, position: number, side: Side, shot: ScreenShot): Promise<Buffer | null> {
    if (shot.status !== "captured") {
        return Promise.resolve(null)
    }

    return readFile(join(runDirectory(runId), imageName(position, side))).catch(() => null)
}

function failedShot(): ScreenShot {
    return { status: "failed", error: "This screen was not taken." }
}

function failedState(error: string): ScreensState {
    return { status: "failed", error, logFile: null, missingRecipePath: null, earlier: null }
}

function parseJson(text: string | null): unknown {
    try {
        return JSON.parse(text ?? "null")
    } catch {
        return null
    }
}
