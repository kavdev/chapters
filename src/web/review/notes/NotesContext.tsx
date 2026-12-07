import { createContext, useContext } from "react"

import type { MessageChapter } from "../../../shared/note"
import type { GuideEffort, GuideModel } from "../../../shared/review"

/** What every note of a review needs to know about the review around it. */
export type NotesContextValue = {
    reviewId: string
    /** The note being brought into view, which opens its card if it is folded. Null once it is in view. */
    shownNoteId: string | null
    /** Every chapter of the review, in order. */
    chapters: readonly MessageChapter[]
    /**
     * The pull request's page on GitHub while the reader has a review started there and not submitted. GitHub
     * then hides a reply inside that review and takes no new comment, so nothing is posted from here. Null
     * otherwise.
     */
    pendingReviewUrl: string | null
    /** The reader's name on GitHub, for a comment drawn while it is on its way there. Null when not known. */
    viewer: string | null
    /** The model and effort the last question was asked with, or the last reply under a note. */
    askModel: GuideModel
    askEffort: GuideEffort
    /** Whether Claude replies under a note as soon as it is saved, and what switches that on and off. */
    claudeReplies: boolean
    onSetClaudeReplies: (claudeReplies: boolean) => void
    /** Opens a chapter by its commit, as a link in an answer does. */
    onOpenChapter: (sha: string) => void
}

const NotesContext = createContext<NotesContextValue | null>(null)

export const NotesProvider = NotesContext.Provider

export function useNotesContext(): NotesContextValue {
    const value = useContext(NotesContext)
    if (!value) {
        throw new Error("A note was drawn outside of a review.")
    }

    return value
}
