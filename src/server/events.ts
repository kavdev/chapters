import { randomUUID } from "node:crypto"
import { EventEmitter, on } from "node:events"

import type { ServerEvent } from "../shared/events"

export type PublishedEvent = { id: string; event: ServerEvent }

/** How many past events a reconnecting page can catch up on before it is told to refetch everything. */
const MAX_REMEMBERED_EVENTS = 500

/**
 * Carries events from the server's services to every open page.
 *
 * Each event gets an id of the form `<bootId>:<sequence>`. A page that reconnects sends the last id it saw and
 * receives what it missed. If the server restarted in between, the boot id no longer matches and the page is told
 * to refetch instead.
 */
export class EventBus {
    readonly bootId = randomUUID()

    private sequence = 0
    private readonly remembered: PublishedEvent[] = []
    private readonly emitter = new EventEmitter()

    constructor() {
        // One listener per open page; there is no meaningful upper bound to warn about.
        this.emitter.setMaxListeners(0)
    }

    publish(event: ServerEvent): void {
        this.sequence += 1
        const published = { id: this.idFor(this.sequence), event }

        this.remembered.push(published)
        if (this.remembered.length > MAX_REMEMBERED_EVENTS) {
            this.remembered.shift()
        }

        this.emitter.emit("event", published)
    }

    /** The id a page that has seen everything so far would hold. */
    currentId(): string {
        return this.idFor(this.sequence)
    }

    /** The events published after `lastEventId`, or null when they can no longer be replayed. */
    eventsSince(lastEventId: string): PublishedEvent[] | null {
        const [bootId, sequenceText] = lastEventId.split(":")
        const lastSequence = Number(sequenceText)
        if (bootId !== this.bootId || !Number.isInteger(lastSequence)) {
            return null
        }

        const oldestRemembered = this.sequence - this.remembered.length + 1
        if (lastSequence > this.sequence || lastSequence + 1 < oldestRemembered) {
            return null
        }

        return this.remembered.slice(this.remembered.length - (this.sequence - lastSequence))
    }

    /**
     * Events as they are published, until the signal aborts. The listener is attached when this is called, not
     * when the result is first read, so a caller can start listening and then replay missed events without a gap.
     */
    listen(signal: AbortSignal | undefined): AsyncIterable<PublishedEvent> {
        const incoming = on(this.emitter, "event", { signal })

        return (async function* () {
            for await (const [published] of incoming) {
                yield published as PublishedEvent
            }
        })()
    }

    private idFor(sequence: number): string {
        return `${this.bootId}:${sequence}`
    }
}
