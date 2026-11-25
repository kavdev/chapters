import { QueryClient } from "@tanstack/react-query"
import { createTRPCClient, createWSClient, httpBatchLink, httpLink, splitLink, wsLink } from "@trpc/client"
import { createTRPCOptionsProxy } from "@trpc/tanstack-react-query"

import type { AppRouter } from "../server/router"

import { runtime } from "./runtime"

const url = `${runtime.serverUrl}/trpc`

/**
 * Requests that wait on GitHub, Linear or Claude, for seconds at a time. Requests made at the same moment are
 * sent as one batch, and a batch is answered when its slowest member is. So these travel alone: next to them in
 * a batch, a review's notes or the last reading of its pull request would wait as long as they do.
 */
const SLOW_REQUESTS = new Set([
    "pullRequest.overview",
    "pullRequest.stack",
    "pullRequest.dependencies",
    "pullRequest.approve",
    "projects.forReview",
    "tickets.list",
    "tickets.move",
    "reviews.open",
    "reviews.openPullRequest",
    "reviews.openInEditor",
])

/**
 * The socket the event stream travels over. A browser gives an address six connections for requests, shared by
 * all of its tabs, and a stream held as a request kept one of them for as long as its tab was open: with six
 * tabs open, no request of any tab got through. A browser counts sockets apart from those six.
 */
const socket = createWSClient({
    url: `${runtime.serverUrl.replace(/^http/, "ws")}/trpc`,
    // A ping lets the page notice a socket that has died without saying so.
    keepAlive: { enabled: true, intervalMs: 15_000, pongTimeoutMs: 10_000 },
})

export const client = createTRPCClient<AppRouter>({
    links: [
        splitLink({
            condition: (operation) => operation.type === "subscription",
            true: wsLink({ client: socket }),
            false: splitLink({
                condition: (operation) => SLOW_REQUESTS.has(operation.path),
                true: httpLink({ url }),
                false: httpBatchLink({ url }),
            }),
        }),
    ],
})

export const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            // The server says when something changes (see useServerEvents), so cached data is trusted until
            // then. Refetching on focus covers anything missed while the page was in the background.
            staleTime: 60_000,
            refetchOnWindowFocus: true,
            retry: 1,
        },
    },
})

export const trpc = createTRPCOptionsProxy<AppRouter>({ client, queryClient })
