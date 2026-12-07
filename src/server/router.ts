import { tracked } from "@trpc/server"
import { z } from "zod"

import { actionKeySchema, registeredActionSchema } from "../shared/action.schema"
import { changeRequestSchema } from "../shared/change.schema"
import type { ServerEvent } from "../shared/events"
import { noteDraftSchema } from "../shared/note.schema"
import { newCommentSchema } from "../shared/reviewThread.schema"
import {
    changeSelectionSchema,
    fileMarkSchema,
    guideEffortSchema,
    guideModelSchema,
    settingsPatchSchema,
    viewStateSchema,
} from "../shared/review.schema"
import { ticketMoveSchema } from "../shared/ticket.schema"

import type { ActionService } from "./actions"
import type { AskService } from "./asks"
import type { ChangeService } from "./changes"
import type { EventBus } from "./events"
import type { GuideService } from "./guides"
import type { LabelService } from "./labels"
import { currentLimits } from "./limits"
import type { LookupService } from "./lookups"
import type { MarkService } from "./marks"
import type { NoteReplyService } from "./noteReplies"
import type { NoteService } from "./notes"
import type { ProjectService } from "./projects"
import type { ReviewService } from "./reviews"
import type { ScreensService } from "./screens/service"
import type { SettingsService } from "./settings"
import type { StackService } from "./stacks"
import type { ThreadService } from "./threads"
import type { TicketService } from "./tickets"
import { protectedProcedure, publicProcedure, router } from "./trpc"

export type Services = {
    events: EventBus
    reviews: ReviewService
    marks: MarkService
    guides: GuideService
    screens: ScreensService
    settings: SettingsService
    tickets: TicketService
    notes: NoteService
    noteReplies: NoteReplyService
    changes: ChangeService
    asks: AskService
    projects: ProjectService
    stacks: StackService
    lookups: LookupService
    threads: ThreadService
    labels: LabelService
    actions: ActionService
    /** Identifies the built page bundle, so a page can tell that it is older than the one on disk. */
    buildId: () => Promise<string>
    /** Answers the command line's challenge with the token (see `challengeAnswer`). */
    answerChallenge: (challenge: string) => string
}

const reviewInput = z.object({ reviewId: z.string() })
const noteInput = z.object({ noteId: z.string() })
/** A commit named by its SHA. Nothing else is accepted, so a page can't pass git an option in its place. */
const commitInput = reviewInput.extend({ sha: z.string().regex(/^[0-9a-f]{7,64}$/) })
/** The Claude model that replies under a note, and how hard it thinks. */
const claudeInput = z.object({ model: guideModelSchema, effort: guideEffortSchema })
/** A label by its name. GitHub allows names of up to 50 characters. */
const labelName = z.string().min(1).max(100)

export function createAppRouter(services: Services) {
    const {
        events,
        reviews,
        marks,
        guides,
        screens,
        settings,
        tickets,
        notes,
        noteReplies,
        changes,
        asks,
        projects,
        stacks,
        lookups,
        threads,
        labels,
        actions,
    } = services

    return router({
        /**
         * Unprotected, so the command line can tell whether the server is up before it sends the token. Given a
         * challenge, the server shows it holds the token by its answer.
         */
        health: publicProcedure
            .input(z.object({ challenge: z.string().max(100) }).optional())
            .query(async ({ input }) => ({
                bootId: events.bootId,
                buildId: await services.buildId(),
                answer: input ? services.answerChallenge(input.challenge) : null,
            })),

        /**
         * The event stream. A page keeps one open for as long as it is on screen and refetches whatever an event
         * names. On reconnect it sends the last id it saw and is caught up, or told to refetch everything.
         */
        events: protectedProcedure
            .input(z.object({ lastEventId: z.string().nullish() }).optional())
            .subscription(async function* (options) {
                // Listen first, so nothing published while the missed events are replayed is lost.
                const live = events.listen(options.signal)
                const lastEventId = options.input?.lastEventId

                const buildId = await services.buildId()
                const hello: ServerEvent = { type: "hello", bootId: events.bootId, buildId }
                yield tracked(lastEventId ?? events.currentId(), hello)

                if (lastEventId) {
                    const missed = events.eventsSince(lastEventId)
                    if (missed === null) {
                        yield tracked(events.currentId(), { type: "resync" } satisfies ServerEvent)
                    } else {
                        for (const published of missed) {
                            yield tracked(published.id, published.event)
                        }
                    }
                }

                for await (const published of live) {
                    yield tracked(published.id, published.event)
                }
            }),

        reviews: router({
            list: protectedProcedure.query(() => reviews.list()),

            open: protectedProcedure
                .input(
                    z.object({
                        directory: z.string(),
                        target: z.string().optional(),
                        base: z.string().optional(),
                        title: z.string().optional(),
                    }),
                )
                .mutation(({ input }) => reviews.open(input)),

            /**
             * Opens the review of another pull request of the same repository, as the project view does for a
             * ticket's pull request. It is the same as `chapters open <number>` run in the repository.
             */
            openPullRequest: protectedProcedure
                .input(reviewInput.extend({ number: z.number().int().positive() }))
                .mutation(async ({ input }) =>
                    reviews.open({
                        directory: await reviews.directoryOf(input.reviewId),
                        target: String(input.number),
                    }),
                ),

            /** Removes a review. Claude's changes for it go first, so no checkout of them is left behind. */
            remove: protectedProcedure.input(reviewInput).mutation(async ({ input }) => {
                await changes.forget(input.reviewId).catch(() => undefined)
                await reviews.remove(input.reviewId)
            }),

            snapshot: protectedProcedure.input(reviewInput).query(({ input }) => reviews.snapshot(input.reviewId)),

            patch: protectedProcedure
                .input(reviewInput.extend({ selection: changeSelectionSchema }))
                .query(async ({ input }) => ({ patch: await reviews.patch(input.reviewId, input.selection) })),

            search: protectedProcedure
                .input(commitInput.extend({ query: z.string().max(200) }))
                .query(({ input }) => reviews.search(input.reviewId, input.sha, input.query)),

            fileAt: protectedProcedure.input(commitInput.extend({ path: z.string() })).query(async ({ input }) => ({
                contents: await reviews.fileAt(input.reviewId, input.sha, input.path),
            })),

            openInEditor: protectedProcedure
                .input(commitInput)
                .mutation(async ({ input }) => ({ directory: await reviews.openInEditor(input.reviewId, input.sha) })),

            filePatch: protectedProcedure
                .input(reviewInput.extend({ selection: changeSelectionSchema, paths: z.array(z.string()).min(1) }))
                .query(async ({ input }) => ({
                    patch: await reviews.filePatch(input.reviewId, input.selection, input.paths),
                })),

            fileContents: protectedProcedure
                .input(
                    reviewInput.extend({
                        selection: changeSelectionSchema,
                        path: z.string(),
                        previousPath: z.string().nullable(),
                    }),
                )
                .query(({ input }) =>
                    reviews.fileContents(input.reviewId, input.selection, input.path, input.previousPath),
                ),

            viewState: protectedProcedure.input(reviewInput).query(({ input }) => reviews.viewState(input.reviewId)),

            setViewState: protectedProcedure
                .input(reviewInput.extend({ viewState: viewStateSchema }))
                .mutation(({ input }) => reviews.setViewState(input.reviewId, input.viewState)),
        }),

        pullRequest: router({
            /** The review's pull request as GitHub has it now, or null for a review of local refs. */
            overview: protectedProcedure.input(reviewInput).query(({ input }) => reviews.pullRequest(input.reviewId)),

            /** The pull request as it was last read, to show at once while `overview` asks GitHub again. */
            lastOverview: protectedProcedure
                .input(reviewInput)
                .query(({ input }) => reviews.lastPullRequest(input.reviewId)),

            approve: protectedProcedure
                .input(reviewInput)
                .mutation(({ input }) => reviews.approvePullRequest(input.reviewId)),

            /** The GitHub stack the review's pull request is part of, or null when it is in none. */
            stack: protectedProcedure.input(reviewInput).query(({ input }) => stacks.forReview(input.reviewId)),

            /**
             * The pull requests this one waits on with no GitHub stack between them: the one whose branch it is
             * based on, and the ones its description says it depends on.
             */
            dependencies: protectedProcedure
                .input(reviewInput)
                .query(({ input }) => stacks.dependencies(input.reviewId)),

            /**
             * The labels of the pull request's repository, each with what its workflows do when it is added. With
             * `maxAge`, in milliseconds, they are read again from GitHub when the server's reading is older.
             */
            labels: protectedProcedure
                .input(reviewInput.extend({ maxAge: z.number().int().positive().optional() }))
                .query(({ input }) => labels.forReview(input.reviewId, input.maxAge)),

            /** Puts labels on the pull request and takes others off, as the signed-in user. */
            editLabels: protectedProcedure
                .input(reviewInput.extend({ add: z.array(labelName).max(20), remove: z.array(labelName).max(20) }))
                .mutation(({ input }) => labels.edit(input.reviewId, { add: input.add, remove: input.remove })),

            /** Takes a label off and puts it back on, which runs again a workflow that runs on it being added. */
            addLabelAgain: protectedProcedure
                .input(reviewInput.extend({ name: labelName }))
                .mutation(({ input }) => labels.addAgain(input.reviewId, input.name)),
        }),

        threads: router({
            /** The review threads of the review's pull request on GitHub, each with its place in the chapters. */
            list: protectedProcedure.input(reviewInput).query(({ input }) => threads.forReview(input.reviewId)),

            /** Posts a comment in a thread on GitHub, as the signed-in user. */
            reply: protectedProcedure
                .input(reviewInput.extend({ threadId: z.string(), body: z.string().trim().min(1).max(60_000) }))
                .mutation(({ input }) => threads.reply(input.reviewId, input.threadId, input.body)),

            /** Where GitHub takes a comment in each file of a chapter, by the file's path. */
            commentable: protectedProcedure
                .input(commitInput)
                .query(({ input }) => threads.commentable(input.reviewId, input.sha)),

            /** Starts a thread on GitHub on lines of a chapter's diff or on a whole file, as the signed-in user. */
            comment: protectedProcedure
                .input(reviewInput.extend({ comment: newCommentSchema }))
                .mutation(({ input }) => threads.comment(input.reviewId, input.comment)),

            /** Comments on a commit as a whole, under the pull request, as the signed-in user. */
            commentOnCommit: protectedProcedure
                .input(commitInput.extend({ body: z.string().trim().min(1).max(60_000) }))
                .mutation(({ input }) => threads.commentOnCommit(input.reviewId, input.sha, input.body)),

            /** The people and teams whose name matches what was typed after an @ in a comment. */
            mentionable: protectedProcedure
                .input(reviewInput.extend({ typed: z.string().max(40) }))
                .query(({ input }) => threads.mentionable(input.reviewId, input.typed)),

            /** Resolves a thread on GitHub, or reopens a resolved one. */
            setResolved: protectedProcedure
                .input(reviewInput.extend({ threadId: z.string(), isResolved: z.boolean() }))
                .mutation(({ input }) => threads.setResolved(input.reviewId, input.threadId, input.isResolved)),
        }),

        notes: router({
            /** The reader's notes on the commits of a review. */
            list: protectedProcedure.input(reviewInput).query(({ input }) => notes.list(input.reviewId)),

            /**
             * Writes a new note. With `claude`, Claude replies under it at once, and the model and effort become
             * the settings' choice, so the next reply starts from them.
             */
            create: protectedProcedure
                .input(reviewInput.extend({ draft: noteDraftSchema, claude: claudeInput.nullable().default(null) }))
                .mutation(async ({ input }) => {
                    const note = await notes.create(input.reviewId, input.draft)
                    if (input.claude) {
                        await settings.update({ askModel: input.claude.model, askEffort: input.claude.effort })
                        await noteReplies.start(input.reviewId, note.id, input.claude)
                    }

                    return note
                }),

            update: protectedProcedure
                .input(noteInput.extend({ body: z.string().trim().min(1) }))
                .mutation(({ input }) => notes.update(input.noteId, input.body)),

            /**
             * Adds a reply under a note. An agent the note was sent to answers this way, through
             * `chapters note reply`, and the reader answers from the page. With `claude` and the review, Claude
             * replies to the reader's words at once.
             */
            reply: protectedProcedure
                .input(
                    noteInput.extend({
                        author: z.enum(["agent", "reader"]),
                        body: z.string().trim().min(1),
                        reviewId: z.string().optional(),
                        claude: claudeInput.nullish(),
                    }),
                )
                .mutation(async ({ input }) => {
                    if (input.claude && input.reviewId && input.author === "reader") {
                        await settings.update({ askModel: input.claude.model, askEffort: input.claude.effort })
                        await noteReplies.start(input.reviewId, input.noteId, input.claude, input.body)

                        return { reviewId: input.reviewId }
                    }

                    return notes.reply(input.noteId, input.author, input.body)
                }),

            /** Answers the choice Claude put under a note with one of its options, by its position. */
            pick: protectedProcedure
                .input(noteInput.extend({ option: z.number().int().nonnegative() }))
                .mutation(({ input }) => notes.pick(input.noteId, input.option)),

            /** Takes back the reader's last pick under a note, while it has not gone to an agent. */
            unpick: protectedProcedure.input(noteInput).mutation(({ input }) => notes.unpick(input.noteId)),

            /** Resolves the thread under a note, which settles it as it stands. Claude is not asked to reply. */
            resolve: protectedProcedure.input(noteInput).mutation(({ input }) => notes.resolve(input.noteId)),

            /** Opens a resolved thread again, while the resolution has not gone to an agent. */
            reopen: protectedProcedure.input(noteInput).mutation(({ input }) => notes.reopen(input.noteId)),

            /**
             * Asks Claude to reply under a note that is there already, or to try again after a reply that did not
             * come. The model and effort become the settings' choice.
             */
            askForReply: protectedProcedure
                .input(reviewInput.extend({ noteId: z.string(), model: guideModelSchema, effort: guideEffortSchema }))
                .mutation(async ({ input }) => {
                    await settings.update({ askModel: input.model, askEffort: input.effort })
                    await noteReplies.start(input.reviewId, input.noteId, { model: input.model, effort: input.effort })
                }),

            remove: protectedProcedure
                .input(z.object({ noteIds: z.array(z.string()).min(1) }))
                .mutation(({ input }) => notes.remove(input.noteIds)),

            /**
             * Asks Claude a question at a place in a commit, or a follow-up in a note that already has one. The
             * model and effort become the settings' choice, so the next question starts from them.
             */
            ask: protectedProcedure
                .input(
                    reviewInput.extend({
                        noteId: z.string().nullable(),
                        draft: noteDraftSchema.nullable(),
                        question: z.string().trim().min(1).max(4000),
                        model: guideModelSchema,
                        effort: guideEffortSchema,
                    }),
                )
                .mutation(async ({ input }) => {
                    const { reviewId, ...question } = input
                    await settings.update({ askModel: input.model, askEffort: input.effort })
                    await asks.ask(reviewId, question)
                }),

            /** Asks a note's last question again, when no answer came to it. */
            retryAsk: protectedProcedure
                .input(reviewInput.extend({ noteId: z.string(), model: guideModelSchema, effort: guideEffortSchema }))
                .mutation(({ input }) => {
                    const { reviewId, ...question } = input

                    return asks.retry(reviewId, question)
                }),

            markSent: protectedProcedure
                .input(z.object({ noteIds: z.array(z.string()).min(1) }))
                .mutation(({ input }) => notes.markSent(input.noteIds)),
        }),

        changes: router({
            /** Claude's changes for the review's notes as they stand, or null when it has none. */
            state: protectedProcedure.input(reviewInput).query(({ input }) => changes.state(input.reviewId)),

            /**
             * Starts making the changes the given notes ask for, and returns once the run is on record. The model,
             * the effort and how the changes land become the settings' choice, so the next run starts from them.
             */
            start: protectedProcedure
                .input(
                    reviewInput.extend({
                        request: changeRequestSchema,
                        model: guideModelSchema,
                        effort: guideEffortSchema,
                    }),
                )
                .mutation(async ({ input }) => {
                    await settings.update({
                        changeModel: input.model,
                        changeEffort: input.effort,
                        changeMode: input.request.mode,
                    })
                    await changes.start(input.reviewId, {
                        noteIds: input.request.noteIds,
                        mode: input.request.mode,
                        model: input.model,
                        effort: input.effort,
                    })
                }),

            /** Stops the run that is making the review's changes. What it made in that run is not kept. */
            stop: protectedProcedure.input(reviewInput).mutation(({ input }) => changes.stop(input.reviewId)),

            /** What a push of the review's changes would do, read afresh: where to, and which commits. */
            pushPlan: protectedProcedure.input(reviewInput).query(({ input }) => changes.pushPlan(input.reviewId)),

            /**
             * Pushes the review's changes to its pull request's branch. The head is the one the reader was shown,
             * so nothing else is pushed in its place.
             */
            push: protectedProcedure
                .input(reviewInput.extend({ headSha: z.string().regex(/^[0-9a-f]{40,64}$/) }))
                .mutation(({ input }) => changes.push(input.reviewId, input.headSha)),

            /** Throws the review's changes away, and puts the notes they answered back as they were. */
            discard: protectedProcedure.input(reviewInput).mutation(({ input }) => changes.discard(input.reviewId)),
        }),

        lookups: router({
            /**
             * Looks something up for a question that Claude is answering in a review: a ticket, a pull request,
             * the repository's history. Claude reaches it through the `lookup` command beside the code.
             */
            run: protectedProcedure
                .input(reviewInput.extend({ args: z.array(z.string()).max(64) }))
                .query(({ input }) => lookups.run(input.reviewId, input.args)),
        }),

        limits: router({
            /** The services that have refused a request for being asked too often, and are left alone for now. */
            read: protectedProcedure.query(() => currentLimits()),
        }),

        projects: router({
            /** The Linear projects the review's tickets belong to, with every ticket of each. */
            forReview: protectedProcedure.input(reviewInput).query(({ input }) => projects.forReview(input.reviewId)),
        }),

        tickets: router({
            /** The Linear tickets the review's commits and its pull request name, with where each stands. */
            list: protectedProcedure.input(reviewInput).query(({ input }) => tickets.list(input.reviewId)),

            /** Moves a ticket to "In Review" or "Ready to Merge" in Linear. */
            move: protectedProcedure
                .input(
                    z.object({ identifier: z.string().regex(/^[A-Z][A-Z0-9]{1,9}-\d{1,6}$/), move: ticketMoveSchema }),
                )
                .mutation(async ({ input }) => {
                    const ticket = await tickets.move(input.identifier, input.move)
                    // The project's list holds this ticket too, in the state it had.
                    projects.forget()

                    return ticket
                }),
        }),

        marks: router({
            /** Every mark on the files this review touches, including marks of older versions of their diffs. */
            list: protectedProcedure.input(reviewInput).query(async ({ input }) => {
                const snapshot = await reviews.snapshot(input.reviewId)
                if (snapshot.status !== "ready") {
                    return []
                }

                const files = snapshot.commits.flatMap((commit) => commit.files)
                const paths = new Set(files.map((file) => file.path))

                return marks.list(await reviews.repositoryKey(input.reviewId), [...paths])
            }),

            set: protectedProcedure
                .input(reviewInput.extend({ marks: z.array(fileMarkSchema), reviewed: z.boolean() }))
                .mutation(async ({ input }) => {
                    await marks.set(await reviews.repositoryKey(input.reviewId), input.marks, input.reviewed)

                    if (input.reviewed) {
                        const shas = input.marks.flatMap((mark) => (mark.commitSha ? [mark.commitSha] : []))
                        await reviews.keepCommits(input.reviewId, shas)
                    }
                }),
        }),

        guides: router({
            /** The guide state of each commit in the review that has one, by the commit's change key. */
            list: protectedProcedure.input(reviewInput).query(async ({ input }) => {
                const snapshot = await reviews.snapshot(input.reviewId)
                if (snapshot.status !== "ready") {
                    return {}
                }

                return guides.states(
                    await reviews.repositoryKey(input.reviewId),
                    snapshot.commits.map((commit) => commit.changeKey),
                )
            }),

            /**
             * Starts writing guides for the named commits and returns at once. The model and effort are kept as
             * the settings' choice, so the next time the page asks, it offers what was used last.
             */
            generate: protectedProcedure
                .input(
                    reviewInput.extend({
                        changeKeys: z.array(z.string()),
                        model: guideModelSchema,
                        effort: guideEffortSchema,
                    }),
                )
                .mutation(async ({ input }) => {
                    const snapshot = await reviews.snapshot(input.reviewId)
                    if (snapshot.status !== "ready") {
                        return
                    }

                    const commits = snapshot.commits.filter((commit) => input.changeKeys.includes(commit.changeKey))
                    const options = { model: input.model, effort: input.effort }

                    await settings.update({ guideModel: options.model, guideEffort: options.effort })
                    await guides.generate(await reviews.repositoryKey(input.reviewId), commits, options)
                }),
        }),

        screens: router({
            /** The screens state of each commit in the review that has one, by the commit's change key. */
            list: protectedProcedure.input(reviewInput).query(async ({ input }) => {
                const snapshot = await reviews.snapshot(input.reviewId)
                if (snapshot.status !== "ready") {
                    return {}
                }

                return screens.states(
                    await reviews.repositoryKey(input.reviewId),
                    snapshot.commits.map((commit) => commit.changeKey),
                )
            }),

            /** Whether the review's repository has a recipe, without which no run can start. */
            hasRecipe: protectedProcedure
                .input(reviewInput)
                .query(async ({ input }) => screens.hasRecipe(await reviews.repositoryKey(input.reviewId))),

            /** Queues a run for each of the commits, in the review's order, and returns at once. */
            generate: protectedProcedure
                .input(
                    reviewInput.extend({
                        changeKeys: z.array(z.string()),
                        model: guideModelSchema,
                        effort: guideEffortSchema,
                    }),
                )
                .mutation(async ({ input }) => {
                    const snapshot = await reviews.snapshot(input.reviewId)
                    if (snapshot.status !== "ready") {
                        return
                    }

                    const repositoryKey = await reviews.repositoryKey(input.reviewId)
                    const commits = snapshot.commits.filter((commit) => input.changeKeys.includes(commit.changeKey))
                    await settings.update({ screensModel: input.model, screensEffort: input.effort })
                    for (const commit of commits) {
                        await screens.generate(repositoryKey, commit, { model: input.model, effort: input.effort })
                    }
                }),

            /** Stops a commit's run, waiting or going on. */
            cancel: protectedProcedure
                .input(reviewInput.extend({ changeKey: z.string() }))
                .mutation(async ({ input }) =>
                    screens.cancel(await reviews.repositoryKey(input.reviewId), input.changeKey),
                ),
        }),

        settings: router({
            read: protectedProcedure.query(() => settings.read()),

            update: protectedProcedure.input(settingsPatchSchema).mutation(({ input }) => settings.update(input)),
        }),

        /** The actions registered for pull requests with `chapters action`, in the order they were registered. */
        actions: router({
            list: protectedProcedure.query(() => actions.list()),

            add: protectedProcedure.input(registeredActionSchema).mutation(({ input }) => actions.add(input)),

            remove: protectedProcedure.input(actionKeySchema).mutation(({ input }) => actions.remove(input)),
        }),
    })
}

export type AppRouter = ReturnType<typeof createAppRouter>
