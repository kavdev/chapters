import { useEffect, useState } from "react"

import type { ServerEvent } from "../shared/events"

import { client, queryClient, trpc } from "./api"
import { runtime } from "./runtime"

type ConnectionState = {
    /** False while the event stream is down. Data on screen may be out of date until it returns. */
    isConnected: boolean
    /** True when the server has a newer build of the page than the one running. */
    isOutdated: boolean
}

function refetchWhatChanged(event: ServerEvent): void {
    switch (event.type) {
        case "resync":
            void queryClient.invalidateQueries()
            break
        case "reviewChanged":
            void queryClient.invalidateQueries(trpc.reviews.snapshot.queryFilter({ reviewId: event.reviewId }))
            void queryClient.invalidateQueries(trpc.marks.list.queryFilter({ reviewId: event.reviewId }))
            void queryClient.invalidateQueries(trpc.notes.list.queryFilter({ reviewId: event.reviewId }))
            // New commits can name tickets the review did not have before.
            void queryClient.invalidateQueries(trpc.tickets.list.queryFilter({ reviewId: event.reviewId }))
            // Claude's changes end once the branch itself shows them, which only a new reading of it tells.
            void queryClient.invalidateQueries(trpc.changes.state.queryFilter({ reviewId: event.reviewId }))
            break
        case "reviewsChanged":
            void queryClient.invalidateQueries(trpc.reviews.list.queryFilter())
            break
        case "marksChanged":
            void queryClient.invalidateQueries(trpc.marks.pathFilter())
            break
        case "guidesChanged":
            void queryClient.invalidateQueries(trpc.guides.pathFilter())
            break
        case "screensChanged":
            void queryClient.invalidateQueries(trpc.screens.pathFilter())
            break
        case "notesChanged":
            void queryClient.invalidateQueries(trpc.notes.pathFilter())
            break
        case "changesChanged":
            void queryClient.invalidateQueries(trpc.changes.pathFilter())
            break
        case "ticketsChanged":
            void queryClient.invalidateQueries(trpc.tickets.pathFilter())
            void queryClient.invalidateQueries(trpc.projects.pathFilter())
            break
        case "settingsChanged":
            void queryClient.invalidateQueries(trpc.settings.pathFilter())
            break
        case "actionsChanged":
            void queryClient.invalidateQueries(trpc.actions.pathFilter())
            break
        case "limitsChanged":
            void queryClient.invalidateQueries(trpc.limits.pathFilter())
            break
        case "hello":
            break
    }
}

/**
 * Keeps the page in step with the server. It holds one event stream open for as long as the page is mounted and
 * refetches the queries each event names. The stream reconnects by itself and resumes from the last event seen.
 */
export function useServerEvents(): ConnectionState {
    const [isConnected, setIsConnected] = useState(false)
    const [isOutdated, setIsOutdated] = useState(false)

    useEffect(() => {
        let hasConnectedBefore = false

        const subscription = client.events.subscribe(
            { lastEventId: null },
            {
                onData: ({ data: event }) => {
                    if (event.type === "hello") {
                        setIsOutdated(runtime.buildId !== "development" && event.buildId !== runtime.buildId)
                    }
                    refetchWhatChanged(event)
                },
                onConnectionStateChange: (state) => {
                    setIsConnected(state.state === "pending")
                    if (state.state === "pending" && hasConnectedBefore) {
                        // Missed events are replayed, but a refetch is cheap insurance after a gap.
                        void queryClient.invalidateQueries()
                    }
                    if (state.state === "pending") {
                        hasConnectedBefore = true
                    }
                },
                onError: () => setIsConnected(false),
            },
        )

        return () => subscription.unsubscribe()
    }, [])

    return { isConnected, isOutdated }
}
