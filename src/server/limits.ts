import type { LimitedService, ServiceLimit } from "../shared/limits.schema"

import type { EventBus } from "./events"

/** A request that was not answered because the service's allowance of requests is used up. */
export class RateLimitedError extends Error {
    constructor(
        readonly service: LimitedService,
        readonly retriesAt: number,
    ) {
        super(`${SERVICE_NAMES[service]}'s request limit is reached. It is asked again at ${timeOf(retriesAt)}.`)
        this.name = "RateLimitedError"
    }
}

const SERVICE_NAMES: Record<LimitedService, string> = { linear: "Linear", github: "GitHub" }

function timeOf(milliseconds: number): string {
    return new Date(milliseconds).toLocaleTimeString()
}

/** When each service that refused a request is asked again, in milliseconds since 1970. */
const retryTimes = new Map<LimitedService, number>()

let events: EventBus | undefined

/** Has the open pages told whenever a service starts refusing requests. */
export function announceLimitsOn(bus: EventBus): void {
    events = bus
}

/**
 * Records that a service refused a request for having been asked too often. Nothing is asked of it again until
 * `retriesAt`: every request made in vain counts against the allowance too.
 */
export function noteLimit(service: LimitedService, retriesAt: number): RateLimitedError {
    retryTimes.set(service, retriesAt)
    events?.publish({ type: "limitsChanged" })
    console.warn(
        `${SERVICE_NAMES[service]} refused a request: its limit is reached. Asking again at ${timeOf(retriesAt)}.`,
    )

    return new RateLimitedError(service, retriesAt)
}

/** Throws when a service has refused a request and its time to be asked again has not come. */
export function refuseWhileLimited(service: LimitedService): void {
    const retriesAt = retryTimes.get(service)
    if (retriesAt === undefined) {
        return
    }
    if (retriesAt <= Date.now()) {
        retryTimes.delete(service)
        return
    }

    throw new RateLimitedError(service, retriesAt)
}

/** The services that are not being asked right now. */
export function currentLimits(): ServiceLimit[] {
    const now = Date.now()

    return [...retryTimes]
        .filter(([, retriesAt]) => retriesAt > now)
        .map(([service, retriesAt]) => ({ service, retriesAt: new Date(retriesAt).toISOString() }))
}
