import { useMutation } from "@tanstack/react-query"
import { useEffect, useState, type ReactNode } from "react"

import { noteSummary, type AskExchange, type Note } from "../../../shared/note"
import { queryClient, trpc } from "../../api"
import { count } from "../../format"
import { GitHubMarkdown } from "../../GitHubMarkdown"
import { SparkIcon } from "../../icons"
import { ModelPicker } from "../guides/ModelPicker"
import { useCollapsed } from "../useCollapsed"

import { CHAPTER_LINK_PREFIX, linkChapters } from "./chapterLinks"
import { CollapseButton, DeleteNoteButton, describePlace } from "./NoteCard"
import styles from "./Notes.module.css"
import { useNotesContext } from "./NotesContext"
import { ThreadInput } from "./ThreadInput"

/** Who answered, how long it took, what it cost and what it read: "Fable 5.2 · High · 41s · $0.18 · read 6 files". */
function describeRun(exchange: AskExchange): string {
    const parts = [exchange.writtenBy]
    if (exchange.durationMs !== null) {
        parts.push(`${Math.round(exchange.durationMs / 1000)}s`)
    }
    if (exchange.costUsd !== null) {
        parts.push(`$${exchange.costUsd.toFixed(2)}`)
    }

    const read = [
        ...(exchange.filesRead > 0 ? [count(exchange.filesRead, "file", "files")] : []),
        ...(exchange.lookups > 0 ? [count(exchange.lookups, "lookup", "lookups")] : []),
    ]
    if (read.length > 0) {
        parts.push(`read ${read.join(", ")}`)
    }

    return parts.join(" · ")
}

/**
 * A question to Claude with its answers, under the lines it was asked on. It is a thread: the box below the last
 * answer takes the next question, which continues the same conversation with everything said so far.
 *
 * While an answer is being written, the line under the question says what Claude is doing at that moment. A
 * commit SHA in an answer that names a chapter of the review is a link that opens the chapter, which is how
 * "this is fixed in a later commit" can be followed.
 */
export function AskCard(props: { note: Note; onDelete: () => void }) {
    const { note } = props
    const context = useNotesContext()
    const [followUp, setFollowUp] = useState("")
    const [model, setModel] = useState(context.askModel)
    const [effort, setEffort] = useState(context.askEffort)
    const [isCollapsed, toggleCollapsed] = useCollapsed(`note:${note.id}`)
    // A question brought into view, from the Notes dialog or while going through the notes, is shown in full.
    const isShown = context.shownNoteId === note.id
    useEffect(() => {
        if (isShown && isCollapsed) {
            toggleCollapsed()
        }
    }, [isShown])
    const last = note.exchanges.at(-1)
    const isRunning = last?.status === "running"

    const refresh = () => queryClient.invalidateQueries(trpc.notes.list.queryFilter({ reviewId: context.reviewId }))
    const ask = useMutation(
        trpc.notes.ask.mutationOptions({
            onSuccess: () => {
                setFollowUp("")
                void refresh()
            },
        }),
    )
    // A question that got no answer can be asked again as it is. The failed attempt is replaced, not kept.
    const retry = useMutation(trpc.notes.retryAsk.mutationOptions({ onSuccess: refresh }))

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

    return (
        <div className={`${styles.note} ${styles.ask}`} data-note-id={note.id}>
            <div className={styles.heading}>
                <SparkIcon />
                <CollapseButton label="Ask" isCollapsed={isCollapsed} onToggle={toggleCollapsed} />
                <span>{describePlace(note)}</span>
                {isCollapsed && <span className={styles.sentSummary}>{noteSummary(note)}</span>}
                <span className={styles.headingEnd}>
                    <DeleteNoteButton
                        question={
                            note.exchanges.some((exchange) => exchange.status === "ready")
                                ? "Delete this question and its answers?"
                                : "Delete this question?"
                        }
                        onDelete={props.onDelete}
                    />
                </span>
            </div>

            {!isCollapsed && (
                <>
                    {note.exchanges.map((exchange, position) => (
                        <div key={position} className={styles.exchange}>
                            <p className={styles.question}>{exchange.question}</p>
                            {exchange.status === "running" && (
                                <p className={styles.reading} role="status">
                                    <span className={styles.working}>
                                        <SparkIcon />
                                    </span>
                                    <span className={styles.shimmer}>
                                        {exchange.activity ?? "Claude is starting"}…
                                    </span>
                                </p>
                            )}
                            {exchange.status === "ready" && exchange.answer && (
                                <>
                                    <div className={styles.answer}>
                                        <GitHubMarkdown
                                            text={linkChapters(exchange.answer, context.chapters)}
                                            renderLink={renderLink}
                                        />
                                    </div>
                                    <p className={styles.run}>{describeRun(exchange)}</p>
                                </>
                            )}
                            {exchange.status === "failed" && (
                                <p className={styles.error} role="alert">
                                    No answer came. {exchange.error}
                                    {exchange === last && (
                                        <button
                                            type="button"
                                            className={`${styles.button} ${styles.retry}`}
                                            disabled={retry.isPending}
                                            title="Asks the same question again"
                                            onClick={() =>
                                                retry.mutate({
                                                    reviewId: context.reviewId,
                                                    noteId: note.id,
                                                    model,
                                                    effort,
                                                })
                                            }
                                        >
                                            Try again
                                        </button>
                                    )}
                                </p>
                            )}
                        </div>
                    ))}

                    <ThreadInput
                        tone="ask"
                        placeholder={isRunning ? "Waiting for the answer…" : "Ask a follow-up…"}
                        value={followUp}
                        onChange={setFollowUp}
                        submitLabel="Ask"
                        busyLabel="Asking…"
                        isBusy={ask.isPending}
                        isDisabled={isRunning}
                        leading={
                            <ModelPicker
                                model={model}
                                effort={effort}
                                title="The model that answers, and how hard it thinks"
                                isCompact
                                onChange={(pickedModel, pickedEffort) => {
                                    setModel(pickedModel)
                                    setEffort(pickedEffort)
                                }}
                            />
                        }
                        error={
                            (ask.error ?? retry.error)
                                ? `The question was not asked. ${(ask.error ?? retry.error)?.message}`
                                : null
                        }
                        onSubmit={() =>
                            ask.mutate({
                                reviewId: context.reviewId,
                                noteId: note.id,
                                draft: null,
                                question: followUp.trim(),
                                model,
                                effort,
                            })
                        }
                    />
                </>
            )}
        </div>
    )
}
