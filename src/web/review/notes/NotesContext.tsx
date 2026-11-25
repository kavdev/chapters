import { createContext, useContext } from "react"

/** What every note of a review needs to know about the review around it. */
export type NotesContextValue = {
    reviewId: string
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
