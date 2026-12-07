import { randomBytes } from "node:crypto"
import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { createActionService } from "./actions"
import { createAskService } from "./asks"
import { challengeAnswer } from "./browserAccess"
import { createChangeService } from "./changes"
import { applyMigrations, openDatabase } from "./database"
import { keepEditorCheckoutsTidy } from "./editor"
import { EventBus } from "./events"
import { createGuideService } from "./guides"
import { createAppServer, readWebBuild } from "./http"
import { createLabelService } from "./labels"
import { announceLimitsOn } from "./limits"
import { createLookupService } from "./lookups"
import { createMarkService } from "./marks"
import { createNoteReplyService } from "./noteReplies"
import { createNoteService } from "./notes"
import { dataDirectory, serverPort, tokenFile } from "./paths"
import { createProjectService } from "./projects"
import { createReviewService } from "./reviews"
import { createAppRouter } from "./router"
import { createScreensService } from "./screens/service"
import { createSettingsService } from "./settings"
import { createStackService } from "./stacks"
import { createThreadService } from "./threads"
import { createTicketService } from "./tickets"
import { readTunnelSettings } from "./tunnel"

/** The token pages must present. Created on first start and kept, so pages opened earlier keep working. */
async function loadOrCreateToken(): Promise<string> {
    try {
        const existing = (await readFile(tokenFile(), "utf8")).trim()
        if (existing) {
            return existing
        }
    } catch {
        // No token yet.
    }

    const token = randomBytes(24).toString("hex")
    await writeFile(tokenFile(), `${token}\n`, { mode: 0o600 })

    return token
}

/**
 * The server holds every open review at once, so a failure in one request must not end it for all of them. What
 * nothing caught is written to the log, and the server carries on. It runs under systemd, which would start it
 * again, but every open page loses its connection for the seconds that takes.
 */
process.on("uncaughtException", (error) => console.error("An error that nothing caught:", error))
process.on("unhandledRejection", (reason) => console.error("A failure that nothing caught:", reason))

async function main(): Promise<void> {
    // The folder holds the token, the keys, the notes and copies of private code: for this user's eyes only. A
    // folder made before it was kept that way is closed up too.
    await mkdir(dataDirectory(), { recursive: true, mode: 0o700 })
    await chmod(dataDirectory(), 0o700)
    await applyMigrations()

    const token = await loadOrCreateToken()
    const database = openDatabase()
    const events = new EventBus()
    const guides = createGuideService(database, events)
    await guides.recoverFromRestart()
    const screens = createScreensService(database, events)
    await screens.recoverFromRestart()
    // Not awaited: tidying old checkouts should not hold up the start.
    keepEditorCheckoutsTidy()

    announceLimitsOn(events)
    const reviews = createReviewService(database, events)

    const lookups = createLookupService(reviews)
    const asks = createAskService(database, reviews, lookups, events)
    await asks.recoverFromRestart()
    asks.keepCheckoutsTidy()
    const notes = createNoteService(database, reviews, events)
    const noteReplies = createNoteReplyService(database, asks, notes)
    await noteReplies.recoverFromRestart()
    const changes = createChangeService(database, reviews, notes, events)
    await changes.recoverFromRestart()

    const tickets = createTicketService(reviews, events)
    const marks = createMarkService(database, events)

    const router = createAppRouter({
        events,
        reviews,
        tickets,
        projects: createProjectService(database, reviews, tickets, marks),
        stacks: createStackService(database, reviews, marks),
        notes,
        noteReplies,
        changes,
        asks,
        lookups,
        threads: createThreadService(reviews),
        labels: createLabelService(reviews),
        marks,
        guides,
        screens,
        settings: createSettingsService(database, events),
        actions: createActionService(database, events),
        buildId: async () => (await readWebBuild())?.script ?? "unbuilt",
        answerChallenge: (challenge) => challengeAnswer(token, challenge),
    })

    const port = serverPort()
    const server = createAppServer({ router, token, port })
    const pidFile = join(dataDirectory(), "server.pid")

    // A port that another program holds may be one waiting for what is sent to Chapters. The server stops rather
    // than run without it, which shows the failure, and systemd tries again.
    const stopOnError = (address: string) => (error: Error) => {
        console.error(`Chapters could not listen on ${address}:`, error)
        process.exit(1)
    }
    server.on("error", stopOnError(`127.0.0.1:${port}`))
    server.listen(port, "127.0.0.1", () => {
        void writeFile(pidFile, `${process.pid}\n`)
        console.log(`Chapters is listening on http://127.0.0.1:${port}`)
    })

    // A browser tries the IPv6 loopback first for a name like chapters.localhost, so the server holds the port
    // there too: another user who took it would be sent the sign-in links. Without IPv6 there is nothing to take.
    const ipv6Server = createAppServer({ router, token, port })
    ipv6Server.on("error", (error: NodeJS.ErrnoException) => {
        if (error.code !== "EADDRNOTAVAIL" && error.code !== "EAFNOSUPPORT") {
            stopOnError(`[::1]:${port}`)(error)
        }
    })
    ipv6Server.listen(port, "::1")

    // A machine linked to the hub also answers the tunnel, on a port of its own (see AppServerOptions.tunnel).
    const tunnel = await readTunnelSettings()
    if (tunnel) {
        const tunnelServer = createAppServer({ router, token, port: tunnel.port, tunnel })
        tunnelServer.on("error", stopOnError(`127.0.0.1:${tunnel.port}`))
        tunnelServer.listen(tunnel.port, "127.0.0.1", () => {
            console.log(
                `Chapters answers the tunnel on 127.0.0.1:${tunnel.port}, for ${tunnel.hubUrl}/${tunnel.machine}/`,
            )
        })
    }

    const shutDown = (): void => {
        void rm(pidFile, { force: true }).finally(() => process.exit(0))
    }
    process.on("SIGINT", shutDown)
    process.on("SIGTERM", shutDown)
}

main().catch((error) => {
    console.error(error)
    process.exit(1)
})
