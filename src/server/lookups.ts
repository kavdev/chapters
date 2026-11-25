import { CommandError, runGitInEmptyFolder } from "./git/run"
import { describeIssue, describePullRequest } from "./github/lookups"
import { keep, type Kept } from "./keep"
import { readLinearKey } from "./linear/api"
import { describeTicketInFull, fetchTicketInFull } from "./linear/ticketInFull"
import { argumentsForGit, LOOKUP_GIT_COMMANDS, refusalOfGit } from "./lookupGit"
import type { ReviewService } from "./reviews"

/** How long a ticket read in full is reused. Several questions on one chapter ask for the same tickets. */
const TICKET_FRESH_MILLISECONDS = 5 * 60_000

/** The most text one lookup gives back. More than this would crowd everything else out of an answer. */
const MAX_LOOKUP_CHARACTERS = 60_000

/** How long a git command of a lookup may run. One that runs longer is asking for too much. */
const GIT_TIMEOUT_MILLISECONDS = 30_000

const LOOKUP_USAGE = `Usage:
  ticket <ID>        A Linear ticket in full: its description, status, comments and project. ID like ENG-4571.
  pr [number]        A pull request on GitHub: description, checks, conversation, comments on lines.
                     Without a number, the pull request under review.
  issue <number>     An issue of the repository on GitHub.
  git <command> ...  Read-only git on the whole repository: ${LOOKUP_GIT_COMMANDS.join(", ")}.
                     There is no checkout, so name a revision: git grep -n <pattern> HEAD -- path.
                     For example: git log -5 '--format=%h %s' -- path/to/file, git show <sha>:path, git blame <sha> -- path`

export type LookupService = ReturnType<typeof createLookupService>

function cut(text: string): string {
    return text.length > MAX_LOOKUP_CHARACTERS
        ? `${text.slice(0, MAX_LOOKUP_CHARACTERS)}\n\n(Cut here. ${(text.length - MAX_LOOKUP_CHARACTERS).toLocaleString()} more characters were left out. Ask for less.)`
        : text
}

function numberOf(text: string | undefined): number | null {
    const match = /^#?(\d+)$/.exec(text ?? "")

    return match ? Number(match[1]) : null
}

/**
 * What Claude may look up outside the code while it answers a question in a review: a Linear ticket, a pull
 * request or an issue on GitHub, and the repository's history. Everything here only reads.
 */
export function createLookupService(reviews: ReviewService) {
    const tickets = new Map<string, Kept<string | null>>()

    /** A ticket in full as Markdown, or null when Linear is not connected or does not know it. */
    async function ticket(identifier: string): Promise<string | null> {
        const key = await readLinearKey()
        if (!key) {
            return null
        }

        return keep(tickets, identifier.toUpperCase(), TICKET_FRESH_MILLISECONDS, async () => {
            const found = await fetchTicketInFull(key, identifier.toUpperCase())

            return found ? describeTicketInFull(found) : null
        })
    }

    async function git(reviewId: string, args: readonly string[]): Promise<string> {
        const [command = "", ...rest] = args
        const refusal = refusalOfGit(command, rest)
        if (refusal) {
            throw new Error(refusal)
        }

        try {
            return await runGitInEmptyFolder(
                await reviews.repositoryKey(reviewId),
                argumentsForGit(command, rest),
                GIT_TIMEOUT_MILLISECONDS,
            )
        } catch (error) {
            // grep says it found nothing by failing, without a word.
            if (error instanceof CommandError && command === "grep" && error.exitCode === 1 && !error.stderr.trim()) {
                return "Nothing matched."
            }
            throw error
        }
    }

    return {
        ticket,

        /** Runs one lookup, as `.chapters/lookup` hands it over, and returns what it found as text. */
        async run(reviewId: string, args: readonly string[]): Promise<string> {
            const [kind, ...rest] = args

            switch (kind) {
                case "ticket": {
                    const identifier = rest[0] ?? ""
                    if (!/^[A-Za-z][A-Za-z0-9]*-\d+$/.test(identifier)) {
                        throw new Error("Name a ticket by its id, such as ENG-4571.")
                    }
                    if (!(await readLinearKey())) {
                        throw new Error("Linear is not connected, so no ticket can be read.")
                    }

                    const found = await ticket(identifier)
                    if (found === null) {
                        throw new Error(`Linear has no ticket ${identifier.toUpperCase()} that this key can see.`)
                    }

                    return cut(found)
                }
                case "pr":
                case "issue": {
                    const repository = await reviews.githubRepository(reviewId)
                    if (!repository) {
                        throw new Error("This repository has no GitHub remote.")
                    }

                    const number =
                        numberOf(rest[0]) ??
                        (kind === "pr" ? (await reviews.pullRequestPlace(reviewId))?.number : null)
                    if (!number) {
                        throw new Error(
                            kind === "pr"
                                ? "This review is of no pull request. Name one by its number."
                                : "Name an issue by its number.",
                        )
                    }

                    return cut(
                        await (kind === "pr"
                            ? describePullRequest(repository, number)
                            : describeIssue(repository, number)),
                    )
                }
                case "git":
                    return cut(await git(reviewId, rest))
                default:
                    throw new Error(LOOKUP_USAGE)
            }
        },
    }
}
