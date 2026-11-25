import type { StackPullRequest } from "../../../shared/stack"

/**
 * Where a stack's pull request is in Chapters, as the part of the address after the page's own: its review when
 * it has one, and otherwise a link that opens one. Followed in the same tab, it swaps the review in place.
 */
export function stackLink(pullRequest: StackPullRequest, fromReviewId: string): string {
    return pullRequest.review
        ? `#review=${pullRequest.review.reviewId}`
        : `#open=${pullRequest.number}&from=${encodeURIComponent(fromReviewId)}`
}
