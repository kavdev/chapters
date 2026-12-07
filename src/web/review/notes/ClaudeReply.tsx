import { useMutation } from "@tanstack/react-query"
import type { ReactNode } from "react"

import { pickedOption, type Note } from "../../../shared/note"
import type { GuideEffort, GuideModel } from "../../../shared/review"
import { queryClient, trpc } from "../../api"
import { formatDate } from "../../format"
import { GitHubMarkdown } from "../../GitHubMarkdown"
import { CheckIcon, SparkIcon } from "../../icons"
import { ModelPicker } from "../guides/ModelPicker"

import { CHAPTER_LINK_PREFIX, linkChapters } from "./chapterLinks"
import styles from "./Notes.module.css"
import { useNotesContext } from "./NotesContext"
import { describeRun } from "./run"

/**
 * The switch that has Claude reply to what is being written, under a note's box, with the model that will reply
 * while it is on. It is one setting for every box: switched off for one note, it stays off for the next.
 */
export function ReplyControls(props: {
    model: GuideModel
    effort: GuideEffort
    onChange: (model: GuideModel, effort: GuideEffort) => void
}) {
    const context = useNotesContext()
    const isOn = context.claudeReplies

    return (
        <>
            <button
                type="button"
                role="switch"
                aria-checked={isOn}
                className={styles.switch}
                title={
                    isOn
                        ? "Claude reads the code and replies here as soon as this is saved. It changes nothing."
                        : "This is saved as it is, and gets no reply."
                }
                // The box keeps the keyboard: a press on the switch must not take it away.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => context.onSetClaudeReplies(!isOn)}
            >
                <span className={styles.track} />
                Claude replies
            </button>
            {isOn && (
                <ModelPicker
                    model={props.model}
                    effort={props.effort}
                    title="The model that replies, and how hard it thinks"
                    isCompact
                    onChange={props.onChange}
                />
            )}
        </>
    )
}

/** Claude's words. A commit SHA in them that names a chapter of the review is a link that opens the chapter. */
function ClaudeWords(props: { text: string }) {
    const context = useNotesContext()
    const renderLink = (href: string, children: ReactNode): ReactNode | undefined =>
        href.startsWith(CHAPTER_LINK_PREFIX) ? (
            <button
                type="button"
                className={styles.chapterLink}
                onClick={() => context.onOpenChapter(href.slice(CHAPTER_LINK_PREFIX.length))}
            >
                {children}
            </button>
        ) : undefined

    return <GitHubMarkdown text={linkChapters(props.text, context.chapters)} renderLink={renderLink} />
}

/**
 * The choice Claude put to the reader in the reply at `position` under a note: its question, and the ways
 * forward as buttons. The first is the one Claude recommends.
 *
 * - While the choice is the last word under the note, a press picks an option. That is the reader's decision,
 *   and it waits to be sent like a reply does.
 * - Until it is sent, and while nothing was said after it, the decision can be taken back.
 * - A choice the reader answered in words, or one that was sent, only shows what was offered.
 */
export function ChoiceOptions(props: {
    note: Note
    position: number
    /** Drawn tighter, for the list of open threads, where a row has little room. */
    isCompact?: boolean
}) {
    const { note, position } = props
    const context = useNotesContext()
    const refresh = () => queryClient.invalidateQueries(trpc.notes.list.queryFilter({ reviewId: context.reviewId }))
    const pick = useMutation(trpc.notes.pick.mutationOptions({ onSuccess: refresh }))
    const unpick = useMutation(trpc.notes.unpick.mutationOptions({ onSuccess: refresh }))

    const choice = note.replies[position]?.choice
    if (!choice) {
        return null
    }

    const picked = pickedOption(note.replies, position)
    const decision = picked === null ? undefined : note.replies[position + 1]
    const isOpen = position === note.replies.length - 1
    const isBusy = pick.isPending || unpick.isPending
    const isUnsent = decision !== undefined && (note.sentAt === null || decision.createdAt > note.sentAt)
    const canChange = isUnsent && position + 1 === note.replies.length - 1
    const failure = pick.error ?? unpick.error

    return (
        <div className={`${styles.choice} ${props.isCompact ? styles.compactChoice : ""}`}>
            <p className={styles.choiceQuestion}>{choice.question}</p>
            <ul className={styles.options} aria-label={choice.question}>
                {choice.options.map((option, optionPosition) => (
                    // The options of a reply never change, so their position tells them apart.
                    <li key={optionPosition}>
                        <button
                            type="button"
                            className={`${styles.option} ${picked === optionPosition ? styles.picked : ""}`}
                            aria-pressed={picked === optionPosition}
                            disabled={!isOpen || isBusy}
                            onClick={() => pick.mutate({ noteId: note.id, option: optionPosition })}
                        >
                            <span className={styles.optionMark}>{picked === optionPosition && <CheckIcon />}</span>
                            <span className={styles.optionLabel}>
                                {option.label}
                                {optionPosition === 0 && <span className={styles.recommended}>Recommended</span>}
                            </span>
                            {option.detail && <span className={styles.optionDetail}>{option.detail}</span>}
                        </button>
                    </li>
                ))}
            </ul>
            {decision && (
                <p className={styles.decision}>
                    <span>Your decision{isUnsent ? " · not sent" : ""}</span>
                    {canChange && (
                        <button
                            type="button"
                            className={styles.link}
                            disabled={isBusy}
                            title="Takes the decision back, so another option can be picked"
                            onClick={() => unpick.mutate({ noteId: note.id })}
                        >
                            Change
                        </button>
                    )}
                </p>
            )}
            {failure && (
                <p className={styles.error} role="alert">
                    The decision was not saved. {failure.message}
                </p>
            )}
        </div>
    )
}

/**
 * The reply of Claude's at `position` under a note.
 *
 * - While it is being written, a line says what Claude is doing at that moment.
 * - Once it is there it shows Claude's words, the choice when Claude put one, and who wrote it and what it took.
 * - One that did not come says why. With `onRetry`, it can be asked for again.
 */
export function ClaudeReply(props: {
    note: Note
    position: number
    /** Asks for the reply again. Given for the last reply under a note, where that is what a failure needs. */
    onRetry?: () => void
    isRetrying?: boolean
}) {
    const reply = props.note.replies[props.position]
    if (!reply) {
        return null
    }

    const { run } = reply
    // A reply with nothing on how it was written is one that is there.
    const status = run?.status ?? "ready"

    return (
        <div className={`${styles.reply} ${styles.claudeReply}`}>
            <div className={styles.replyHeading}>
                <SparkIcon />
                <span className={styles.kind}>Claude</span>
                <span>{formatDate(reply.createdAt)}</span>
            </div>
            {status === "running" && (
                <p className={styles.reading} role="status">
                    <span className={styles.working}>
                        <SparkIcon />
                    </span>
                    <span className={styles.shimmer}>{run?.activity ?? "Claude is starting"}…</span>
                </p>
            )}
            {status === "ready" && (
                <>
                    {reply.body.trim() !== "" && (
                        <div className={styles.replyBody}>
                            <ClaudeWords text={reply.body} />
                        </div>
                    )}
                    <ChoiceOptions note={props.note} position={props.position} />
                    {run && <p className={styles.run}>{describeRun(run)}</p>}
                </>
            )}
            {status === "failed" && (
                <p className={styles.error} role="alert">
                    No reply came. {run?.error}
                    {props.onRetry && (
                        <button
                            type="button"
                            className={`${styles.button} ${styles.retry}`}
                            disabled={props.isRetrying}
                            title="Asks Claude for the reply again"
                            onClick={props.onRetry}
                        >
                            Try again
                        </button>
                    )}
                </p>
            )}
        </div>
    )
}
