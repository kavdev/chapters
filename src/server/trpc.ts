import { initTRPC, TRPCError } from "@trpc/server"

/** What every request carries: whether it came from this tool's own page or from its command line. */
type Context = { isAuthorized: boolean }

const trpc = initTRPC.context<Context>().create({
    sse: {
        // A ping keeps an idle event stream open and lets the page notice a dead one.
        ping: { enabled: true, intervalMs: 15_000 },
        client: { reconnectAfterInactivityMs: 40_000 },
    },
})

export const router = trpc.router
export const publicProcedure = trpc.procedure

/**
 * A procedure only this tool may call: the page the server serves, known by its origin and the browser's cookie,
 * and the command line, known by the access token. Anything else, such as another website open in the browser or
 * another program on the machine, is refused, so it cannot read the user's code through the server.
 */
export const protectedProcedure = trpc.procedure.use(({ ctx, next }) => {
    if (!ctx.isAuthorized) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Missing or wrong access token." })
    }

    return next()
})
