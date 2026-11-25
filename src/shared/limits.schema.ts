/**
 * The schemas of the limits a service puts on how often it is asked, and the types inferred from them. There is
 * nothing here but schemas, so the file has no plain twin, and the page imports its types with `import type`.
 */
import { z } from "zod"

/** A service Chapters reads from that lets an account ask only so often. */
const limitedServiceSchema = z.enum(["linear", "github"])
export type LimitedService = z.infer<typeof limitedServiceSchema>

/** A service that has refused a request for having been asked too often. */
const serviceLimitSchema = z.object({
    service: limitedServiceSchema,
    /** When Chapters asks the service again, as an ISO timestamp. Until then what was read last stays. */
    retriesAt: z.string(),
})
export type ServiceLimit = z.infer<typeof serviceLimitSchema>
