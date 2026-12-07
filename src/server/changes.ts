import { randomBytes } from "node:crypto"
import { existsSync } from "node:fs"
import { lstat, mkdir, readFile, realpath, rm, symlink } from "node:fs/promises"
import { dirname, join } from "node:path"

import { z } from "zod"

import { canBeActedOn, type ChangeMode, type ChangeState, type PushedCommit, type PushPlan } from "../shared/change"
import { changeModeSchema, changeStateSchema } from "../shared/change.schema"
import { notesByChapter, noteSummary, threadState, type Note, type NoteReply } from "../shared/note"
import {
    GUIDE_EFFORTS,
    GUIDE_MODELS,
    ROOT_BASE,
    type CommitSummary,
    type GuideEffort,
    type GuideModel,
} from "../shared/review"

import { stepsOf } from "./askActivity"
import { runClaude } from "./claude"
import type { Database } from "./database"
import type { EventBus } from "./events"
import type { ChangeRun } from "./generated/prisma/client"
import { resolveRevision } from "./git/repository"
import { CommandError, runGit, runGitHubCli, runGitInCheckout } from "./git/run"
import type { NoteService } from "./notes"
import { dataDirectory } from "./paths"
import type { ReviewService } from "./reviews"
import { withShortParagraphs } from "./shortParagraphs"

/** A run is stopped after this long, whatever Claude is doing. */
const RUN_TIMEOUT_MILLISECONDS = 60 * 60_000

/** The most of the repository's CLAUDE.md that Claude is handed in the prompt. */
const MAX_INSTRUCTION_CHARACTERS = 60_000

/** The words a note's heading is named by in a refusal. */
const NAMED_WORDS = 8

const INSTRUCTIONS = `You are making the changes a senior engineer decided on while reviewing a branch one commit at a time. They call the commits "chapters". Each note below is on a place in a chapter and says what they want changed. Where a reply of Claude's under a note offered ways forward, the reader's decision follows it. Where the reader resolved the thread under a note, what was last said in it is what they decided. Make every change the notes ask for, and nothing they do not ask for.

The working directory is a checkout of the branch made for this, at the branch's last commit. Nobody else works in it. The reader sees your commits in their review page, and it is they who push them.`

const AS_NEW_COMMITS = `How the changes land: as new commits.
- Make each note's change as a new commit on top of the branch. Two notes that are one change go in one commit.
- Rewrite nothing that is there: no amend, no rebase, no reset.
- Write each commit's message the way the branch's own commits are written. Read \`git log\` first, and keep to its tense, its length and its trailers.`

/**
 * How the changes land when each goes into its chapter, for a branch that starts from `mergeBaseSha`, or from the
 * repository's first commit when that is null. A branch with a merge among its chapters is rebased with its
 * merges kept, since a plain rebase would take them out.
 */
function intoChapters(mergeBaseSha: string | null, hasMerges: boolean): string {
    const rebase = [
        "GIT_SEQUENCE_EDITOR=true git rebase --interactive --autosquash",
        ...(hasMerges ? ["--rebase-merges"] : []),
        mergeBaseSha ?? "--root",
    ].join(" ")

    return `How the changes land: each in its chapter.
- A note's change belongs in the chapter the note is on, which the note's heading names by its SHA. Commit it with \`git commit --fixup=<that SHA>\`.
- When every change is committed, fold them in: \`${rebase}\`.
- If the rebase stops on a conflict, resolve it so that each later chapter still does what it did, and continue. If it cannot be resolved cleanly, run \`git rebase --abort\`, leave that change as a commit of its own on top, and say so in your answer to its note.
- Unless a note asks for it, change no commit's message, and do not reorder, split, merge or drop commits: the branch keeps the same chapters with the same subjects in the same order. Where a note asks to split, merge, reword, reorder or drop chapters, do it with an interactive rebase, and keep the code at the end what the notes ask for.
- A change that belongs in no chapter, such as a file none of them touches, is a new commit on top, with a message written the way the branch's own are.`
}

const RULES = `Rules:
- Never push, and never run \`gh\`. Pushing is switched off in this checkout, so an attempt only fails.
- Write to nothing outside this checkout: no ticket, no pull request, no comment, no message.
- Follow the repository's own instructions, which are given below. Before you change files in a folder that has a CLAUDE.md of its own, read it. Where the instructions point at another file, read it when it bears on what you change.
- Check what you change the way the repository does: run the tests and the checks that cover it, and fix what your change broke. When something cannot be run here, say what and why.
- When a note cannot or should not be done as it is written, do not do something else in its place. Leave it, and say why in your answer to it.
- Leave nothing uncommitted. At the end \`git status\` is clean.

The shape of your answer:
- summary: what you did overall, as a few bullets of Markdown, each one or two short sentences: the commits you made or changed, what you ran to check them, and what the reader should look at first.
- notes: one entry for every note, by the id in brackets after it. done says whether its change was made. reply is read under the note in the reader's page: one to three sentences on what you did and where, or on why you did not. Name a commit by its short SHA in backticks, as it is at the end, after any rebase.`

/** What a note gets under it when Claude's answer has nothing for it. */
const NO_ANSWER = "Claude gave no answer for this note. See what it says about the changes as a whole."

/**
 * Claude's answer in the shape `--json-schema` asks for. It is kept loose, so that an answer a little off the
 * rules is still read and set right by `readChangeAnswer`, not thrown away.
 */
const changeAnswerSchema = z.object({
    summary: z
        .string()
        .describe(
            "What you did overall, as a few bullets of Markdown, each one or two short sentences: the commits you made or changed, what you ran to check them, and what the reader should look at first.",
        ),
    notes: z
        .array(
            z.object({
                id: z.string().describe("The note's id, as it is in brackets after the note."),
                done: z.boolean().describe("Whether the note's change was made."),
                reply: z
                    .string()
                    .describe(
                        "Read under the note: one to three sentences on what you did and where, or on why you did not. A commit is named by its short SHA in backticks, as it is at the end.",
                    ),
            }),
        )
        .describe("One entry for every note, by the id in brackets after it."),
})

/** The same shape as JSON Schema, which `--json-schema` takes. */
const CHANGE_ANSWER_JSON_SCHEMA = z.toJSONSchema(changeAnswerSchema, { target: "draft-7" })

/** What the row of a set of changes remembers of each note a run answered. See `ChangeRun.notes`. */
const answeredNotesSchema = z.array(z.object({ noteId: z.string(), sentAt: z.string().nullable() }))
type AnsweredNote = z.infer<typeof answeredNotesSchema>[number]

/** Where git would push to, as the starts of the addresses a push is refused for. */
const PUSHED_ADDRESS_STARTS = ["/", "https://", "http://", "ssh://", "git@", "git://", "file://"]

/** The address every push is sent to instead, which nothing answers. */
const REFUSED_ADDRESS = "chapters-does-not-push://refused/"

/** The setting that sends a push to the refused address, for every address that starts with its value. */
const REFUSED_FOR_PUSH = `url.${REFUSED_ADDRESS}.pushInsteadOf`

/** The setting that sends git to the refused address whatever it does, for every address that starts with its value. */
const REFUSED_FOR_ALL = `url.${REFUSED_ADDRESS}.insteadOf`

/** A GitHub token that is no login at all. */
const NO_GITHUB_TOKEN = "chapters-does-not-use-github"

/** A remote of a repository, with its addresses as the settings have them, before git rewrites any. */
export type RemoteAddresses = {
    name: string
    /** Its `url` settings: where it fetches from, and where it pushes to when it has no `pushurl`. */
    urls: readonly string[]
    /** Its `pushurl` settings: where it pushes to instead, when it has any. */
    pushUrls: readonly string[]
}

/**
 * The remotes that `git config --null --get-regexp` lists the addresses of. Each entry is a setting's name, a line
 * break and its value, and a zero byte ends it.
 */
export function remotesOfSettings(output: string): RemoteAddresses[] {
    const remotes = new Map<string, { name: string; urls: string[]; pushUrls: string[] }>()
    for (const entry of output.split("\0")) {
        const nameEnd = entry.indexOf("\n")
        if (nameEnd === -1) {
            continue
        }

        const setting = entry.slice(0, nameEnd)
        const name = setting.slice("remote.".length, setting.lastIndexOf("."))
        const remote = remotes.get(name) ?? { name, urls: [], pushUrls: [] }
        remotes.set(name, remote)
        const addresses = setting.endsWith(".pushurl") ? remote.pushUrls : remote.urls
        addresses.push(entry.slice(nameEnd + 1))
    }

    return [...remotes.values()]
}

/**
 * What is added to Claude's environment so that nothing it runs can push or use GitHub, however it is called.
 *
 * Git is given settings through the environment that rewrite every address it would push to into one it cannot
 * reach, so a push fails whichever way git is called: `git push`, `git -C . push`, a script that pushes.
 *
 * - An address that starts the way addresses do is refused for a push, which covers one typed by hand.
 * - Each remote's own address is refused for a push by name. Git takes the longest rule that fits, and nothing
 *   is longer than the whole address, so a rule of the user's own that rewrites it does not win.
 * - A remote's `pushurl` is not rewritten by a rule for pushes, so it is refused outright, by name. Fetching from
 *   that one address fails too, which the changes do not need.
 * - `gh` gets a token that is no login, so it can do nothing on GitHub.
 *
 * `requireNoPush` asks git afterwards whether every remote is in fact refused. The guard stops a push made by
 * accident or by a script. It does not stop one that takes these settings out on purpose.
 */
export function pushGuardEnvironment(remotes: readonly RemoteAddresses[]): Record<string, string> {
    const settings = [
        ...PUSHED_ADDRESS_STARTS.map((start) => ({ name: REFUSED_FOR_PUSH, value: start })),
        ...remotes.flatMap((remote) => [
            ...remote.urls.map((address) => ({ name: REFUSED_FOR_PUSH, value: address })),
            ...remote.pushUrls.map((address) => ({ name: REFUSED_FOR_ALL, value: address })),
        ]),
        // An empty value would fit every address there is, fetches included.
    ].filter((setting) => setting.value !== "")

    const environment: Record<string, string> = { GIT_CONFIG_COUNT: String(settings.length) }
    for (const [position, setting] of settings.entries()) {
        environment[`GIT_CONFIG_KEY_${position}`] = setting.name
        environment[`GIT_CONFIG_VALUE_${position}`] = setting.value
    }

    return {
        ...environment,
        GH_TOKEN: NO_GITHUB_TOKEN,
        GITHUB_TOKEN: NO_GITHUB_TOKEN,
        GH_ENTERPRISE_TOKEN: NO_GITHUB_TOKEN,
        GITHUB_ENTERPRISE_TOKEN: NO_GITHUB_TOKEN,
    }
}

/**
 * The flags Claude Code makes the changes with: every tool, without asking, except a push or `gh`, and none of
 * the user's own settings, CLAUDE.md files or MCP servers. The repository's CLAUDE.md is in the prompt instead.
 * The answer's shape is added by the caller.
 */
export function changeClaudeArgs(model: GuideModel, effort: GuideEffort): string[] {
    return [
        "--model",
        GUIDE_MODELS[model].id,
        "--effort",
        effort,
        "--permission-mode",
        "bypassPermissions",
        "--disallowedTools",
        "Bash(git push:*)",
        "Bash(gh:*)",
        "--strict-mcp-config",
        "--setting-sources",
        "",
    ]
}

/** What Claude is told to make the changes from. */
export type ChangeContext = {
    mode: ChangeMode
    /** The repository's CLAUDE.md, or null when it has none. */
    instructions: string | null
    reviewTitle: string
    /** The chapters, oldest first, as the review shows them. */
    commits: readonly CommitSummary[]
    /** The commit the branch starts from, or null for a review that starts at the repository's first commit. */
    mergeBaseSha: string | null
    /** The notes to act on, in the order the review lists them. */
    notes: readonly Note[]
}

/**
 * What Claude is told to make the changes with: what it is doing and how the changes land, the rules, the
 * repository's own instructions, the review's chapters, and the notes under the chapter each is on.
 */
export function buildChangePrompt(context: ChangeContext): string {
    const chapters = context.commits.map((commit, position) => ({
        number: position + 1,
        sha: commit.sha,
        subject: commit.subject,
        changeKey: commit.changeKey,
    }))
    const chapterLines = chapters.map(
        (chapter) => `${chapter.number}. \`${chapter.sha.slice(0, 7)}\` ${chapter.subject}`,
    )
    const instructions = context.instructions ?? "The repository has no CLAUDE.md."
    const hasMerges = context.commits.some((commit) => commit.isMerge)
    const start =
        context.mergeBaseSha === null
            ? "The branch is reviewed from the repository's first commit."
            : `The branch starts from \`${context.mergeBaseSha.slice(0, 7)}\`.`

    return [
        INSTRUCTIONS,
        context.mode === "fold" ? intoChapters(context.mergeBaseSha, hasMerges) : AS_NEW_COMMITS,
        RULES,
        `# The repository's instructions\n\n${instructions}`,
        `# The review\n\n${context.reviewTitle}\n\n${chapterLines.join("\n")}\n\n${start}`,
        `# The notes\n\n${notesByChapter(chapters, context.notes).join("\n\n")}`,
    ].join("\n\n")
}

/**
 * Whether a branch still has the chapters it had, with the same subjects in the same order, whatever follows
 * them. Folding a fix into its chapter leaves this so. A rebase that dropped, moved or renamed a chapter does not.
 */
export function keepsChapters(before: readonly string[], after: readonly string[]): boolean {
    return before.length <= after.length && before.every((subject, position) => after[position] === subject)
}

/**
 * What the summary says first when the chapters are not the ones the branch had, with the same subjects in the same
 * order: the subjects no longer there, and how many chapters there were and are. Null when they are the same.
 */
export function changedChaptersNotice(before: readonly string[], after: readonly string[]): string | null {
    if (keepsChapters(before, after)) {
        return null
    }

    const kept = new Set(after)
    const gone = before.filter((subject) => !kept.has(subject))
    const count = `The branch had ${before.length} chapters and now has ${after.length}.`
    const lines = [
        `**The chapters changed.** ${count} A push replaces them on GitHub, so check them before you push.`,
        ...(gone.length > 0
            ? ["", "No longer there under the same subject:", ...gone.map((subject) => `- ${subject}`)]
            : []),
    ]

    return lines.join("\n")
}

/**
 * The repository's CLAUDE.md as Claude is handed it. One longer than the prompt can carry is cut, and says where
 * the rest is.
 */
export function instructionsWithin(text: string, file: string): string {
    if (text.length <= MAX_INSTRUCTION_CHARACTERS) {
        return text
    }

    return `${text.slice(0, MAX_INSTRUCTION_CHARACTERS)}\n\n(The instructions go on in \`${file}\`. Read the rest there.)`
}

/** A note's id as Claude may write it: bare, in brackets, or as "note <id>". */
function bareNoteId(id: string): string {
    return id
        .trim()
        .replace(/^\[?\s*(?:note\s+)?|\s*\]$/gi, "")
        .trim()
}

/**
 * Claude's answer as it is kept: what it says it did overall, and for each note given whether its change was
 * made and what to say under it. A note Claude said nothing about, or gave no words, is not done, and says so.
 * Entries for notes that were not given are dropped. No paragraph is longer than three sentences; see
 * `withShortParagraphs`. Throws when Claude Code returned no answer in the shape.
 */
export function readChangeAnswer(
    structuredOutput: unknown,
    noteIds: readonly string[],
): { summary: string; answers: Map<string, { isDone: boolean; reply: string }> } {
    const parsed = changeAnswerSchema.safeParse(structuredOutput)
    if (!parsed.success) {
        throw new Error("Claude Code returned no answer about the changes.")
    }

    const answers = new Map<string, { isDone: boolean; reply: string }>()
    for (const noteId of noteIds) {
        const entry = parsed.data.notes.find((candidate) => bareNoteId(candidate.id) === noteId)
        const reply = entry?.reply.trim() ?? ""
        answers.set(
            noteId,
            entry && reply !== ""
                ? { isDone: entry.done, reply: withShortParagraphs(reply) }
                : { isDone: false, reply: NO_ANSWER },
        )
    }

    return { summary: withShortParagraphs(parsed.data.summary.trim()), answers }
}

/**
 * How Chapters pushes Claude's changes to a branch on GitHub. The lease makes the push go through only while the
 * branch on GitHub is still where the changes started from, whether it adds commits or replaces them.
 */
export function pushArguments(push: { branch: string; headSha: string; startSha: string }): string[] {
    return [
        "push",
        `--force-with-lease=refs/heads/${push.branch}:${push.startSha}`,
        "origin",
        `${push.headSha}:refs/heads/${push.branch}`,
    ]
}

/** A word as a shell reads it: as it is when it is plain, otherwise in single quotes. */
function shellWord(word: string): string {
    return /^[A-Za-z0-9_./-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`
}

/**
 * The command the reader runs to move a local branch to Claude's changes. A branch checked out somewhere is moved
 * in that checkout, so its files follow: forward when the changes add to it, and with `reset --keep` when they
 * replace commits, which refuses to lose work that is not committed. A branch checked out nowhere is moved in
 * place, from the main checkout.
 */
export function moveCommand(move: {
    branch: string
    headSha: string
    /** The checkout the branch is checked out in, or null when it is in none. */
    checkedOutAt: string | null
    mainCheckout: string
    /** Whether the changes only add commits to the branch as it is. */
    isFastForward: boolean
}): string {
    if (move.checkedOutAt === null) {
        return `git -C ${shellWord(move.mainCheckout)} branch --force ${shellWord(move.branch)} ${move.headSha}`
    }

    const how = move.isFastForward ? "merge --ff-only" : "reset --keep"

    return `git -C ${shellWord(move.checkedOutAt)} ${how} ${move.headSha}`
}

/** The paths `git status --porcelain` lists: each file that is changed and not committed, by its path now. */
export function pathsOfStatus(output: string): string[] {
    return output
        .split("\n")
        .filter((line) => line.length > 3)
        .map((line) => {
            const path = line.slice(3)
            const renamed = path.indexOf(" -> ")

            return renamed === -1 ? path : path.slice(renamed + " -> ".length)
        })
}

/** Why a note cannot be given to Claude to act on, naming it by its first words. */
function whyNotReady(note: Note): string {
    const words = noteSummary(note).split(" ")
    const named = `"${words.slice(0, NAMED_WORDS).join(" ")}${words.length > NAMED_WORDS ? "…" : ""}"`

    switch (threadState(note)) {
        case null:
            return `${named} is a question to Claude, not a note to act on.`
        case "replying":
            return `Claude is still replying under the note ${named}. Wait for its reply, then start again.`
        case "waiting":
            return `The note ${named} waits on you. Answer what is open under it, or leave it out.`
        default:
            // A note that was sent, and nothing was said under it since.
            return `The note ${named} was acted on already, and nothing was said under it since.`
    }
}

/** The checkout Claude makes a review's changes in. */
function checkoutOf(reviewId: string): string {
    return join(dataDirectory(), "changes", reviewId)
}

/** The ref that keeps a review's changes, so git does not delete their commits. */
function changesRef(reviewId: string): string {
    return `refs/chapters/changes/${reviewId}`
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error)
}

/** Text as the JSON it is, or null when it is none. */
function parseJson(text: string): unknown {
    try {
        return JSON.parse(text)
    } catch {
        return null
    }
}

/** Whether a directory is a checkout of the repository, at its top: one that can be reset and used again. */
async function isCheckoutOf(directory: string, gitDirectory: string): Promise<boolean> {
    try {
        const output = await runGitInCheckout(directory, [
            "rev-parse",
            "--path-format=absolute",
            "--show-toplevel",
            "--git-common-dir",
        ])
        const [topLevel = "", commonDirectory = ""] = output.trim().split("\n")
        const [ownTopLevel, ownDirectory, ownGitDirectory, sharedGitDirectory] = await Promise.all([
            realpath(topLevel),
            realpath(directory),
            realpath(commonDirectory),
            realpath(gitDirectory),
        ])

        return ownTopLevel === ownDirectory && ownGitDirectory === sharedGitDirectory
    } catch {
        return false
    }
}

/**
 * Removes a review's checkout. Git removes the worktree and its entry in the repository; a directory git no longer
 * knows as a worktree is removed as plain files, and its stale entry is pruned afterwards. Never throws.
 */
async function removeCheckout(gitDirectory: string, directory: string): Promise<void> {
    try {
        await runGit(gitDirectory, ["worktree", "remove", "--force", directory])
    } catch {
        await rm(directory, { recursive: true, force: true }).catch(() => undefined)
        await runGit(gitDirectory, ["worktree", "prune"]).catch(() => undefined)
    }
}

/**
 * Puts a checkout at a commit with nothing else in it: a rebase Claude left is given up, and what it changed and
 * did not commit is thrown away. HEAD is detached first, so a branch Claude may have switched to is not moved.
 */
async function resetCheckout(directory: string, sha: string): Promise<void> {
    await runGitInCheckout(directory, ["rebase", "--abort"]).catch(() => undefined)
    await runGitInCheckout(directory, ["checkout", "--force", "--detach", sha])
    await runGitInCheckout(directory, ["reset", "--hard", sha])
    await runGitInCheckout(directory, ["clean", "-fd"])
}

/** The repository's main checkout: the first worktree git lists, or the folder that holds the git directory. */
async function mainCheckoutOf(gitDirectory: string): Promise<string> {
    const listing = await runGit(gitDirectory, ["worktree", "list", "--porcelain"]).catch(() => "")
    const firstLine = listing.split("\n")[0] ?? ""

    return firstLine.startsWith("worktree ") ? firstLine.slice("worktree ".length) : dirname(gitDirectory)
}

/** The checkout a branch is checked out in, or null when it is in none. */
async function checkoutOfBranch(gitDirectory: string, branchRef: string): Promise<string | null> {
    const listing = await runGit(gitDirectory, ["worktree", "list", "--porcelain"]).catch(() => "")
    for (const entry of listing.split("\n\n")) {
        const lines = entry.split("\n")
        const path = lines.find((line) => line.startsWith("worktree "))?.slice("worktree ".length)
        if (path && lines.includes(`branch ${branchRef}`)) {
            return path
        }
    }

    return null
}

/**
 * Gives the checkout the main checkout's `.env`, as a link, when the main checkout has one, the checkout has none,
 * and git ignores it there: what the tests and checks need to run, without its secrets ever being committed.
 */
async function linkEnvironmentFile(gitDirectory: string, checkout: string): Promise<void> {
    const source = join(await mainCheckoutOf(gitDirectory), ".env")
    const target = join(checkout, ".env")
    const hasOwn = await lstat(target).then(
        () => true,
        () => false,
    )
    if (hasOwn || !existsSync(source)) {
        return
    }

    const isIgnored = await runGitInCheckout(checkout, ["check-ignore", "--quiet", ".env"]).then(
        () => true,
        () => false,
    )
    if (isIgnored) {
        await symlink(source, target)
    }
}

/**
 * A checkout of the repository at a commit, for Claude to work in: the one there already, reset, or a new one.
 * Whatever else is in its place is removed first.
 */
async function prepareCheckout(gitDirectory: string, checkout: string, sha: string): Promise<void> {
    if (await isCheckoutOf(checkout, gitDirectory)) {
        await resetCheckout(checkout, sha)
    } else {
        await removeCheckout(gitDirectory, checkout)
        await mkdir(dirname(checkout), { recursive: true })
        await runGit(gitDirectory, ["worktree", "add", "--detach", checkout, sha])
    }
    await linkEnvironmentFile(gitDirectory, checkout)
}

/** The repository's CLAUDE.md in a checkout, at its root or in `.claude/`, or null when it has none. */
async function readInstructions(checkout: string): Promise<string | null> {
    for (const file of ["CLAUDE.md", ".claude/CLAUDE.md"]) {
        const text = await readFile(join(checkout, file), "utf8").catch(() => null)
        if (text !== null) {
            return instructionsWithin(text, file)
        }
    }

    return null
}

/** The commits in `toSha` and not in `fromSha`, oldest first. Empty when git does not have one of them. */
async function commitsBetween(gitDirectory: string, fromSha: string | null, toSha: string): Promise<PushedCommit[]> {
    if (fromSha === null) {
        return []
    }

    const log = await runGit(gitDirectory, ["log", "--reverse", "--format=%H%x1f%s", `${fromSha}..${toSha}`]).catch(
        () => "",
    )

    return log
        .split("\n")
        .filter((line) => line !== "")
        .map((line) => {
            const [sha = "", subject = ""] = line.split("\x1f")

            return { sha, subject }
        })
}

/** Whether one commit is part of another's history. Git answers "no" with exit code 1; anything else is thrown. */
async function isAncestor(gitDirectory: string, ancestorSha: string, descendantSha: string): Promise<boolean> {
    try {
        await runGit(gitDirectory, ["merge-base", "--is-ancestor", ancestorSha, descendantSha])

        return true
    } catch (error) {
        if (error instanceof CommandError && error.exitCode === 1) {
            return false
        }

        throw error
    }
}

/** The remotes of a checkout's repository, with their addresses as the settings have them. */
async function readRemotes(checkout: string): Promise<RemoteAddresses[]> {
    const settings = ["config", "--null", "--get-regexp", "^remote\\..+\\.(url|pushurl)$"]
    const output = await runGitInCheckout(checkout, settings).catch((error: unknown) => {
        // Git answers "nothing by that name" with exit code 1, which is a repository without a remote.
        if (error instanceof CommandError && error.exitCode === 1) {
            return ""
        }

        throw error
    })

    return remotesOfSettings(output)
}

/**
 * Makes sure a push to each remote of a checkout would be refused under the guard: git is asked where it would
 * push to, with the guard in its environment. Throws when a remote is still open, so Claude is never started in
 * a checkout it could push from by accident.
 */
async function requireNoPush(
    checkout: string,
    remotes: readonly RemoteAddresses[],
    guard: Readonly<Record<string, string>>,
): Promise<void> {
    for (const remote of remotes) {
        const output = await runGitInCheckout(checkout, ["remote", "get-url", "--push", "--all", remote.name], guard)
        const addresses = output.split("\n").filter((line) => line !== "")
        if (addresses.length === 0 || addresses.some((address) => !address.startsWith(REFUSED_ADDRESS))) {
            throw new Error(
                `Chapters could not switch off pushing to the remote ${remote.name} in Claude's checkout, so Claude was not started.`,
            )
        }
    }
}

/** Whether a rebase is under way in a checkout: one that was started, and neither finished nor given up. */
async function isRebasing(checkout: string): Promise<boolean> {
    const output = await runGitInCheckout(checkout, [
        "rev-parse",
        "--path-format=absolute",
        "--git-path",
        "rebase-merge",
        "--git-path",
        "rebase-apply",
    ])

    return output
        .split("\n")
        .filter((path) => path !== "")
        .some((path) => existsSync(path))
}

/**
 * The subjects of a branch's chapters, oldest first, as the review lists them: along the head's first parents,
 * from the merge base, or from the repository's first commit when that is null.
 */
async function chapterSubjects(gitDirectory: string, mergeBaseSha: string | null, headSha: string): Promise<string[]> {
    const log = await runGit(gitDirectory, [
        "log",
        "--first-parent",
        "--reverse",
        "--format=%H%x1f%s",
        mergeBaseSha === null ? headSha : `${mergeBaseSha}..${headSha}`,
    ])

    return log
        .split("\n")
        .filter((line) => line !== "")
        .map((line) => line.slice(line.indexOf("\x1f") + 1))
}

/** What GitHub says of a pull request that a push needs: whether it is open, and where its branch is. */
const pushedPullRequestSchema = z.object({
    state: z.string(),
    headRefName: z.string(),
    headRefOid: z.string(),
    isCrossRepository: z.boolean(),
    headRepositoryOwner: z.object({ login: z.string() }).nullable().catch(null),
    headRepository: z.object({ name: z.string() }).nullable().catch(null),
})

/** Why a push did not go through, in the reader's words where git's own would not say it. */
function whyNotPushed(error: unknown): string {
    const words = error instanceof CommandError ? error.stderr.trim() : messageOf(error)

    // What git calls a lease that did not hold: the branch is no longer where the changes started from.
    return words.includes("stale info")
        ? "The branch moved on GitHub just now, so nothing was pushed. Discard the changes and have them made again on the branch as it is now."
        : words
}

function parseAnsweredNotes(text: string): AnsweredNote[] {
    try {
        return answeredNotesSchema.parse(JSON.parse(text))
    } catch {
        return []
    }
}

function toChangeState(row: ChangeRun): ChangeState {
    return {
        id: row.id,
        status: changeStateSchema.shape.status.catch("failed").parse(row.status),
        mode: changeModeSchema.catch("commits").parse(row.mode),
        writtenBy: row.model,
        activity: row.activity,
        startedAt: row.startedAt.toISOString(),
        durationMs: row.durationMs,
        costUsd: row.costUsd,
        error: row.error,
        summary: row.summary,
        noteCount: row.noteCount,
        startSha: row.startSha,
        resultSha: row.resultSha,
    }
}

export type ChangeRequestOptions = {
    noteIds: readonly string[]
    mode: ChangeMode
    model: GuideModel
    effort: GuideEffort
}

export type ChangeService = ReturnType<typeof createChangeService>

/**
 * The changes Claude makes for a review's notes. Claude Code runs headless in a checkout of the review's own,
 * with every tool but a push, and commits what the notes ask for. The review then shows its commits in place of
 * the branch, until the reader pushes them or discards them.
 *
 * A review has one set of changes at most. Making them again builds on what an earlier run left, and the notes
 * each run answered are remembered, so discarding puts them back as they were.
 */
export function createChangeService(database: Database, reviews: ReviewService, notes: NoteService, events: EventBus) {
    /** The run going on for each review, by review id: what stops it, and its end. */
    const runs = new Map<string, { controller: AbortController; finished: Promise<void> }>()

    /**
     * Removes a review's changes: their row, their checkout and their ref, after which the review shows the
     * branch. The row goes first. Were the ref to go first and the row to stay, the review would go on showing
     * commits that git is free to delete.
     */
    async function remove(row: ChangeRun): Promise<void> {
        await database.changeRun.deleteMany({ where: { id: row.id } })
        await removeCheckout(row.repositoryKey, checkoutOf(row.reviewId))
        await runGit(row.repositoryKey, ["update-ref", "-d", changesRef(row.reviewId)]).catch(() => undefined)
        events.publish({ type: "changesChanged" })
        events.publish({ type: "reviewChanged", reviewId: row.reviewId })
    }

    /**
     * Whether the branch now has a review's changes, which ends them.
     *
     * - The branch is at them: pushed and fetched back, or moved there by the reader.
     * - They were pushed, and the branch has moved since. The push only goes through while the branch is where
     *   the changes started, so wherever it is seen next comes after them, even when somebody has pushed on top.
     * - The reader moved a local branch to them and has committed more since.
     */
    async function hasLanded(row: ChangeRun): Promise<boolean> {
        if (row.status === "running" || row.resultSha === null) {
            return false
        }

        const ownHeadSha = await reviews.ownHeadSha(row.reviewId)
        if (ownHeadSha === null || ownHeadSha === row.startSha) {
            return false
        }

        return (
            ownHeadSha === row.resultSha ||
            row.status === "pushed" ||
            (await isAncestor(row.repositoryKey, row.resultSha, ownHeadSha).catch(() => false))
        )
    }

    /** A review's changes as they stand, after ending them when the branch has them. Null when there are none. */
    async function currentRow(reviewId: string): Promise<ChangeRun | null> {
        const row = await database.changeRun.findUnique({ where: { reviewId } })
        if (!row) {
            return null
        }
        if (await hasLanded(row)) {
            await remove(row)

            return null
        }

        return row
    }

    /** Where a review's changes would go, and where that branch is now. */
    async function targetOf(
        row: ChangeRun,
        resultSha: string,
    ): Promise<{ target: PushPlan["target"]; branchHeadSha: string | null }> {
        const gitDirectory = row.repositoryKey
        const [place, info] = await Promise.all([reviews.pullRequestPlace(row.reviewId), reviews.info(row.reviewId)])

        if (place && info.pullRequestUrl) {
            const fields = "state,headRefName,headRefOid,isCrossRepository,headRepositoryOwner,headRepository"
            const output = await runGitHubCli(await reviews.directoryOf(row.reviewId), [
                "pr",
                "view",
                info.pullRequestUrl,
                "--json",
                fields,
            ]).catch((error: unknown) => {
                const words = error instanceof CommandError ? error.stderr.trim() : messageOf(error)
                throw new Error(`Could not read the pull request from GitHub, so nothing can be pushed yet. ${words}`)
            })
            const answer = pushedPullRequestSchema.safeParse(parseJson(output))
            if (!answer.success) {
                throw new Error(
                    "Could not read the pull request from GitHub, so nothing can be pushed yet. Its answer was not the one expected.",
                )
            }
            const pullRequest = answer.data
            const branchHeadSha = pullRequest.headRefOid
            if (pullRequest.state !== "OPEN") {
                const reason =
                    pullRequest.state === "MERGED" ? "The pull request is merged." : "The pull request is closed."

                return { target: { kind: "none", reason }, branchHeadSha }
            }
            if (pullRequest.isCrossRepository) {
                const fork = `${pullRequest.headRepositoryOwner?.login ?? "?"}/${pullRequest.headRepository?.name ?? "?"}`
                const reason = `The pull request's branch is in a fork (${fork}). Chapters only pushes to a branch of the repository itself.`

                return { target: { kind: "none", reason }, branchHeadSha }
            }

            return {
                target: { kind: "pullRequest", repository: place.repository, branch: pullRequest.headRefName },
                branchHeadSha,
            }
        }

        if (info.headRef.startsWith("refs/heads/")) {
            const branch = info.headRef.slice("refs/heads/".length)
            const [branchHeadSha, checkedOutAt, mainCheckout] = await Promise.all([
                resolveRevision(gitDirectory, info.headRef),
                checkoutOfBranch(gitDirectory, info.headRef),
                mainCheckoutOf(gitDirectory),
            ])
            const isFastForward =
                branchHeadSha !== null && (await isAncestor(gitDirectory, branchHeadSha, resultSha).catch(() => false))
            const command = moveCommand({ branch, headSha: resultSha, checkedOutAt, mainCheckout, isFastForward })

            return { target: { kind: "branch", branch, command }, branchHeadSha }
        }

        const reason = `This review is of commits that are on no branch, so there is nothing to move. Claude's changes end at ${resultSha.slice(0, 7)}.`

        return { target: { kind: "none", reason }, branchHeadSha: await reviews.ownHeadSha(row.reviewId) }
    }

    async function planOf(row: ChangeRun): Promise<PushPlan> {
        const resultSha = row.resultSha
        if (resultSha === null) {
            throw new Error("There are no changes of Claude's to push.")
        }

        const gitDirectory = row.repositoryKey
        const [status, { target, branchHeadSha }] = await Promise.all([
            runGitInCheckout(checkoutOf(row.reviewId), ["-c", "core.quotepath=off", "status", "--porcelain"]).catch(
                () => "",
            ),
            targetOf(row, resultSha),
        ])
        const [commits, replaced] = await Promise.all([
            commitsBetween(gitDirectory, branchHeadSha, resultSha),
            branchHeadSha === null ? [] : commitsBetween(gitDirectory, resultSha, branchHeadSha),
        ])

        return {
            headSha: resultSha,
            target,
            commits,
            replaced,
            hasBranchMoved: branchHeadSha !== row.startSha,
            uncommittedPaths: pathsOfStatus(status),
        }
    }

    /**
     * Makes the changes, in the background of `start`. Every write to the row goes through one queue, in the order
     * it was made, so a late activity can't land on top of the end. Whatever ends the run, the checkout is left at
     * the result it ends with, and nothing else.
     */
    async function execute(row: ChangeRun, options: ChangeRequestOptions, controller: AbortController): Promise<void> {
        const { reviewId, repositoryKey: gitDirectory } = row
        const signal = controller.signal
        const checkout = checkoutOf(reviewId)
        const headBefore = row.resultSha ?? row.startSha
        const startedAt = Date.now()
        const timer = setTimeout(
            () =>
                controller.abort(
                    new Error(
                        `Claude took longer than ${RUN_TIMEOUT_MILLISECONDS / 60_000} minutes to make the changes, so it was stopped.`,
                    ),
                ),
            RUN_TIMEOUT_MILLISECONDS,
        )

        let writes: Promise<unknown> = Promise.resolve()
        const write = (data: Partial<ChangeRun>): Promise<unknown> => {
            writes = writes
                .then(() => database.changeRun.updateMany({ where: { id: row.id }, data }))
                .then(() => events.publish({ type: "changesChanged" }))
                .catch(() => undefined)

            return writes
        }

        try {
            await prepareCheckout(gitDirectory, checkout, headBefore)
            signal.throwIfAborted()

            const [instructions, snapshot, listed] = await Promise.all([
                readInstructions(checkout),
                reviews.snapshot(reviewId),
                notes.list(reviewId),
            ])
            if (snapshot.status !== "ready") {
                throw new Error(snapshot.reason)
            }
            const given = listed.filter((note) => options.noteIds.includes(note.id))
            // A review from the root starts at the empty tree, which is no commit a rebase can start from.
            const mergeBaseSha = snapshot.review.baseRef === ROOT_BASE ? null : snapshot.mergeBaseSha
            const prompt = buildChangePrompt({
                mode: options.mode,
                instructions,
                reviewTitle: snapshot.review.title,
                commits: snapshot.commits,
                mergeBaseSha,
                notes: given,
            })

            const remotes = await readRemotes(checkout)
            const guard = pushGuardEnvironment(remotes)
            await requireNoPush(checkout, remotes, guard)

            void write({ activity: null })
            signal.throwIfAborted()
            const run = await runClaude({
                args: [
                    ...changeClaudeArgs(options.model, options.effort),
                    "--json-schema",
                    JSON.stringify(CHANGE_ANSWER_JSON_SCHEMA),
                ],
                workingDirectory: checkout,
                prompt,
                timeoutMilliseconds: RUN_TIMEOUT_MILLISECONDS,
                signal,
                environment: guard,
                onEvent: (event) => {
                    for (const step of stepsOf(event, checkout)) {
                        // The answer is handed in through a tool call, which `stepsOf` calls writing a reply.
                        const activity =
                            step.activity === "Writing the reply" ? "Writing up what it did" : step.activity
                        void write({ activity })
                    }
                },
            })

            const { summary, answers } = readChangeAnswer(
                run.structuredOutput,
                given.map((note) => note.id),
            )
            // In the middle of a rebase the checkout is at a chapter partway through, with the later ones missing.
            if (await isRebasing(checkout)) {
                throw new Error("Claude left a rebase unfinished, so its changes were dropped.")
            }
            const headAfter = (await runGitInCheckout(checkout, ["rev-parse", "HEAD"])).trim()
            const startsFromBase = mergeBaseSha === null || (await isAncestor(gitDirectory, mergeBaseSha, headAfter))
            if (!startsFromBase) {
                throw new Error(
                    "Claude left the branch on commits that do not start from its base, so its changes were dropped.",
                )
            }
            if (options.mode === "commits" && !(await isAncestor(gitDirectory, headBefore, headAfter))) {
                throw new Error(
                    "Claude rewrote commits although it was asked to add new ones, so its changes were dropped.",
                )
            }
            // A note may ask for the chapters to be split, merged or renamed, so a branch whose chapters changed is
            // kept. Since a push replaces the branch on GitHub, the summary says so first, for the reader to check.
            const subjectsBefore = snapshot.commits.map((commit) => commit.subject)
            const subjectsAfter =
                options.mode === "fold" ? await chapterSubjects(gitDirectory, mergeBaseSha, headAfter) : []
            const chapterNotice = options.mode === "fold" ? changedChaptersNotice(subjectsBefore, subjectsAfter) : null
            // Past this point the changes are kept, so a stop that comes now is too late for them.
            signal.throwIfAborted()
            await runGit(gitDirectory, ["update-ref", changesRef(reviewId), headAfter])

            // A note Claude did is sent; one it did not keeps waiting to be sent, with Claude's reason the last
            // word under it. Either way discarding the changes takes the reply away and puts the note back.
            const createdAt = new Date().toISOString()
            for (const note of given) {
                const answer = answers.get(note.id) ?? { isDone: false, reply: NO_ANSWER }
                const reply: NoteReply = { author: "claude", body: answer.reply, createdAt, change: row.id }
                await notes
                    .changeReplies(
                        note.id,
                        (replies) => [...replies, reply],
                        answer.isDone ? { sentAt: new Date() } : {},
                    )
                    .catch(() => null)
            }

            const current = await database.changeRun.findUnique({ where: { id: row.id } })
            const answered = parseAnsweredNotes(current?.notes ?? "[]")
            const known = new Set(answered.map((entry) => entry.noteId))
            const added = given
                .filter((note) => !known.has(note.id))
                .map((note) => ({ noteId: note.id, sentAt: note.sentAt }))

            await write({
                status: "ready",
                resultSha: headAfter === row.startSha ? null : headAfter,
                summary: chapterNotice ? `${chapterNotice}\n\n${summary}` : summary,
                activity: null,
                durationMs: Date.now() - startedAt,
                costUsd: run.costUsd,
                notes: JSON.stringify([...answered, ...added]),
            })
            events.publish({ type: "reviewChanged", reviewId })
        } catch (error) {
            const reason = signal.aborted ? signal.reason : error
            await resetCheckout(checkout, headBefore).catch(() => undefined)
            await write({
                status: "failed",
                error: messageOf(reason),
                activity: null,
                durationMs: Date.now() - startedAt,
            })
        } finally {
            clearTimeout(timer)
        }
    }

    return {
        /**
         * The changes of a review as they stand, or null when it has none. Once the branch has them, pushed and
         * fetched back or moved by the reader, they are over: their checkout and ref are removed, and it is null.
         */
        async state(reviewId: string): Promise<ChangeState | null> {
            const row = await currentRow(reviewId)

            return row ? toChangeState(row) : null
        },

        /**
         * Starts making the changes the given notes ask for. It returns once the run is on record; the work
         * follows, and the pages are told as it moves on. A review that has changes already gets more on top of
         * them.
         */
        async start(reviewId: string, options: ChangeRequestOptions): Promise<void> {
            const snapshot = await reviews.snapshot(reviewId)
            if (snapshot.status !== "ready") {
                throw new Error(
                    `The review can't be read from git right now, so there is nothing to change. ${snapshot.reason}`,
                )
            }

            const existing = await currentRow(reviewId)
            if (existing?.status === "running" || runs.has(reviewId)) {
                throw new Error("Claude is making the changes already. Wait for it to finish, or stop it first.")
            }
            if (existing?.status === "pushed") {
                throw new Error(
                    "These changes were pushed, and the branch does not show them yet. Start again once it does.",
                )
            }

            const listed = await notes.list(reviewId)
            for (const noteId of options.noteIds) {
                const note = listed.find((candidate) => candidate.id === noteId)
                if (!note) {
                    throw new Error(`There is no note ${noteId} in this review. It may have been deleted.`)
                }
                if (!canBeActedOn(note)) {
                    throw new Error(whyNotReady(note))
                }
            }

            const ownHeadSha = await reviews.ownHeadSha(reviewId)
            if (ownHeadSha === null) {
                throw new Error("The review's branch is gone from this repository, so there is nothing to change.")
            }
            // More changes on top of ones that can no longer be pushed could not be pushed either.
            if (existing && existing.resultSha !== null && ownHeadSha !== existing.startSha) {
                throw new Error(
                    "The branch has moved since Claude made its changes, which are not pushed. Discard them, then have them made again on the branch as it is now.",
                )
            }
            if (runs.has(reviewId)) {
                throw new Error("Claude is making the changes already. Wait for it to finish, or stop it first.")
            }

            // On record before anything is awaited, so a second start at the same moment is refused.
            const controller = new AbortController()
            const run = { controller, finished: Promise.resolve() }
            runs.set(reviewId, run)
            try {
                const fields = {
                    status: "running",
                    mode: options.mode,
                    model: `${GUIDE_MODELS[options.model].label} · ${GUIDE_EFFORTS[options.effort]}`,
                    activity: "Getting a checkout of the branch",
                    error: null,
                    noteCount: options.noteIds.length,
                    startedAt: new Date(),
                    durationMs: null,
                    costUsd: null,
                }
                const row = existing
                    ? await database.changeRun.update({
                          where: { id: existing.id },
                          // Without a result, the changes start from the branch as it is now.
                          data: { ...fields, ...(existing.resultSha === null ? { startSha: ownHeadSha } : {}) },
                      })
                    : await database.changeRun.create({
                          data: {
                              ...fields,
                              id: randomBytes(8).toString("hex"),
                              reviewId,
                              repositoryKey: await reviews.repositoryKey(reviewId),
                              startSha: ownHeadSha,
                          },
                      })
                events.publish({ type: "changesChanged" })

                run.finished = execute(row, options, controller).finally(() => runs.delete(reviewId))
            } catch (error) {
                runs.delete(reviewId)
                throw error
            }
        },

        /** Stops the review's run. Nothing it made in that run is kept. Does nothing when no run is going. */
        async stop(reviewId: string): Promise<void> {
            runs.get(reviewId)?.controller.abort(new Error("Stopped before the changes were finished."))
        },

        /** What a push of the review's changes would do, read afresh: where to, and which commits. */
        async pushPlan(reviewId: string): Promise<PushPlan> {
            const row = await currentRow(reviewId)
            if (!row) {
                throw new Error("There are no changes of Claude's to push.")
            }

            return planOf(row)
        },

        /**
         * Pushes the review's changes to its pull request's branch, exactly the head the reader was shown, and only
         * while that branch is where the changes started from. The review keeps showing them until GitHub reports
         * the branch at them, and `state` then ends them.
         */
        async push(reviewId: string, headSha: string): Promise<void> {
            const row = await currentRow(reviewId)
            if (!row?.resultSha) {
                throw new Error("There are no changes of Claude's to push.")
            }
            if (row.status === "running" || runs.has(reviewId)) {
                throw new Error("Claude is still making changes. Wait for it to finish before pushing.")
            }
            if (row.status === "pushed") {
                throw new Error("The changes were pushed already.")
            }

            const plan = await planOf(row)
            if (plan.target.kind === "branch") {
                throw new Error(
                    `This review is of a local branch, which Chapters does not push. Move ${plan.target.branch} to the changes with: ${plan.target.command}`,
                )
            }
            if (plan.target.kind === "none") {
                throw new Error(plan.target.reason)
            }
            if (plan.headSha !== headSha) {
                throw new Error(
                    "The changes are no longer the ones you were shown. Look at them again before pushing.",
                )
            }
            if (plan.hasBranchMoved) {
                throw new Error(
                    "The branch has moved on GitHub since Claude made these changes, so they were not pushed. Discard them and have them made again on the branch as it is now.",
                )
            }

            // The only push of the feature. It runs with the server's own environment, without the guard. It runs
            // in Claude's checkout, which is at the commit being pushed, so that a hook of the repository's that
            // runs before a push has the files to check. Without that checkout it runs against the git directory.
            const push = pushArguments({ branch: plan.target.branch, headSha, startSha: row.startSha })
            const checkout = checkoutOf(reviewId)
            const pushing = (await isCheckoutOf(checkout, row.repositoryKey))
                ? runGitInCheckout(checkout, push)
                : runGit(row.repositoryKey, push)
            await pushing.catch((error: unknown) => {
                throw new Error(whyNotPushed(error))
            })

            await database.changeRun.update({ where: { id: row.id }, data: { status: "pushed" } })
            reviews.forgetPullRequest(reviewId)
            events.publish({ type: "changesChanged" })
        },

        /**
         * Throws the review's changes away: a run going is stopped first, and the checkout and the ref go. When
         * the changes had made commits, every note they answered is put back as it was before them, without
         * Claude's replies about them. Does nothing when there are none.
         */
        async discard(reviewId: string): Promise<void> {
            const found = await database.changeRun.findUnique({ where: { reviewId } })
            if (!found) {
                return
            }
            if (found.status === "pushed") {
                throw new Error("The changes were pushed already.")
            }

            const run = runs.get(reviewId)
            if (run) {
                run.controller.abort(new Error("Stopped before the changes were finished."))
                await run.finished
            }

            // The run may have finished as it was stopped, with a result and notes of its own.
            const row = (await database.changeRun.findUnique({ where: { id: found.id } })) ?? found
            if (row.resultSha !== null) {
                for (const entry of parseAnsweredNotes(row.notes)) {
                    // A note deleted since has nothing to put back, and must not keep the rest from going.
                    await notes
                        .changeReplies(entry.noteId, (replies) => replies.filter((reply) => reply.change !== row.id), {
                            sentAt: entry.sentAt === null ? null : new Date(entry.sentAt),
                        })
                        .catch(() => null)
                }
            }

            await remove(row)
        },

        /**
         * Removes every trace of a review's changes, for a review that is itself being removed: a run going is
         * stopped first, and the row, the checkout and the ref go, pushed or not. The notes are left as they are,
         * since they go with the review.
         */
        async forget(reviewId: string): Promise<void> {
            const run = runs.get(reviewId)
            if (run) {
                run.controller.abort(new Error("Stopped before the changes were finished."))
                await run.finished
            }

            const row = await database.changeRun.findUnique({ where: { reviewId } })
            if (row) {
                await remove(row)
            }
        },

        /**
         * Tidies up after a server that stopped mid-run: a run left "running" will never finish, so it is marked
         * failed, and its checkout is put back at the result it had before.
         */
        async recoverFromRestart(): Promise<void> {
            const running = await database.changeRun.findMany({ where: { status: "running" } })
            for (const row of running) {
                await resetCheckout(checkoutOf(row.reviewId), row.resultSha ?? row.startSha).catch(() => undefined)
                await database.changeRun.update({
                    where: { id: row.id },
                    data: {
                        status: "failed",
                        error: "The server restarted while Claude was making the changes.",
                        activity: null,
                    },
                })
            }
            for (const repositoryKey of new Set(running.map((row) => row.repositoryKey))) {
                await runGit(repositoryKey, ["worktree", "prune"]).catch(() => undefined)
            }
        },
    }
}
