/** Telling that Linear's request limit is reached, and how long Linear is left alone after that. */

/**
 * How long Linear is left alone after it refuses a request. Its allowance is not given back all at once at the
 * end of an hour: it refills steadily, so a minute later there is room again for what a page needs.
 */
export const ASK_LINEAR_AGAIN_AFTER_MILLISECONDS = 60_000

export type LinearAnswer<Result> = { data?: Result; errors?: { message: string; extensions?: { code?: string } }[] }

/** Whether Linear refused a request because the key's allowance of requests is used up. */
export function isLinearLimit(status: number, errors: LinearAnswer<unknown>["errors"]): boolean {
    return (
        status === 429 ||
        (errors ?? []).some(
            (error) => error.extensions?.code === "RATELIMITED" || /rate limit exceeded/i.test(error.message),
        )
    )
}
