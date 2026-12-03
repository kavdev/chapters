import { readFile } from "node:fs/promises"
import { basename, dirname } from "node:path"

import { z } from "zod"

import { runGit } from "../git/run"

import { recipeFile } from "./files"

const viewportSizeSchema = z.object({ width: z.number().int().positive(), height: z.number().int().positive() })

/** The sizes a recipe gets when it names none: a common laptop window, and a common phone held upright. */
const DESKTOP_VIEWPORT = { width: 1280, height: 800 }
const PHONE_VIEWPORT = { width: 390, height: 844 }

/**
 * How Chapters runs one repository's app to take its screens: the commands that prepare, start, sign in to and
 * clean up after it, and how the browser looks at it. The user writes it once per repository.
 */
export const recipeSchema = z.object({
    /** Run in the checkout before each start, such as installing packages or applying migrations. */
    setup: z.string().min(1).optional(),
    /** Runs the app on `$CHAPTERS_PORT` until it is stopped. */
    start: z.string().min(1),
    ready: z.object({
        /** A path the app answers once it is up. Any answer below 500 counts. */
        path: z.string().startsWith("/"),
        timeoutSeconds: z.number().int().positive().default(300),
    }),
    /** Prints the cookies of a signed-in user as a JSON array of `{ name, value }` on standard output. */
    login: z.string().min(1).optional(),
    /** Run once at the end of a run, also after a failure, to clean up what setup or start left behind. */
    teardown: z.string().min(1).optional(),
    /** The two sizes of browser a screen can be taken at. Claude picks one for each screen. */
    viewports: z
        .object({
            desktop: viewportSizeSchema.default(DESKTOP_VIEWPORT),
            phone: viewportSizeSchema.default(PHONE_VIEWPORT),
        })
        .default({ desktop: DESKTOP_VIEWPORT, phone: PHONE_VIEWPORT }),
    deviceScaleFactor: z.number().positive().max(4).default(2),
    /** Elements hidden on every screenshot, such as a debug toolbar, so they don't show up as a change. */
    hideSelectors: z.array(z.string().min(1)).default([]),
    /** Told to Claude as is: what the app is, who is signed in, which addresses are worth trying. */
    notes: z.string().default(""),
})
export type Recipe = z.infer<typeof recipeSchema>

/** The cookies `login` prints. Only the name and value are used; the browser is told the rest. */
export const loginCookiesSchema = z.array(z.object({ name: z.string().min(1), value: z.string() }))
export type LoginCookie = z.infer<typeof loginCookiesSchema>[number]

/** What reading a repository's recipe found: the recipe, or that there is none where it is expected. */
export type RecipeReading = { status: "found"; recipe: Recipe } | { status: "missing"; path: string }

/**
 * The repository's main working tree, which the recipe's commands get as `CHAPTERS_MAIN_CHECKOUT`. Git always
 * lists it first. A review's repository key is the shared git directory, which every worktree has in common, and
 * for a repository git can't list it is taken to sit in the folder that holds the git directory.
 */
export async function mainCheckoutOf(gitDirectory: string): Promise<string> {
    const listing = await runGit(gitDirectory, ["worktree", "list", "--porcelain"]).catch(() => "")
    const firstLine = listing.split("\n")[0] ?? ""

    return firstLine.startsWith("worktree ") ? firstLine.slice("worktree ".length) : dirname(gitDirectory)
}

/** The name a repository's recipe is filed under: the folder name of its main working tree, such as `roopairs_api`. */
export async function repositoryNameOf(gitDirectory: string): Promise<string> {
    return basename(await mainCheckoutOf(gitDirectory))
}

/** Reads and checks a repository's recipe. A recipe that is there but wrong is an error that says what is wrong. */
export async function readRecipe(repositoryName: string): Promise<RecipeReading> {
    const path = recipeFile(repositoryName)
    let text: string
    try {
        text = await readFile(path, "utf8")
    } catch {
        return { status: "missing", path }
    }

    return { status: "found", recipe: parseRecipe(text, path) }
}

/** Turns a recipe file's text into a recipe, or throws an error that names the file and each field that is wrong. */
export function parseRecipe(text: string, path: string): Recipe {
    let value: unknown
    try {
        value = JSON.parse(text)
    } catch (error) {
        throw new Error(`The screens recipe at ${path} is not valid JSON. ${(error as Error).message}`)
    }

    const parsed = recipeSchema.safeParse(value)
    if (!parsed.success) {
        const problems = parsed.error.issues.map((issue) => `${issue.path.join(".") || "(top)"}: ${issue.message}`)
        throw new Error(`The screens recipe at ${path} is not right. ${problems.join("; ")}`)
    }

    return parsed.data
}

/**
 * Reads the cookies `login` printed. Whatever it wrote before the JSON array, such as a warning, is skipped, so
 * the array is taken from the last line that starts one.
 */
export function parseLoginCookies(output: string): LoginCookie[] {
    const lines = output.trim().split("\n")
    const start = lines.findLastIndex((line) => line.trimStart().startsWith("["))
    if (start === -1) {
        throw new Error("The recipe's login command printed no JSON array of cookies.")
    }

    let value: unknown
    try {
        value = JSON.parse(lines.slice(start).join("\n"))
    } catch (error) {
        throw new Error(
            `The recipe's login command printed cookies that are not valid JSON. ${(error as Error).message}`,
        )
    }

    const parsed = loginCookiesSchema.safeParse(value)
    if (!parsed.success) {
        throw new Error("The recipe's login command must print a JSON array of { name, value } cookies.")
    }

    return parsed.data
}
