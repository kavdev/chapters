/**
 * What the server tells open pages. An event names what changed; the page then refetches that slice. Events carry
 * no data of their own, so a missed or repeated event can never leave the page with wrong content.
 */
export type ServerEvent =
    /** First event on every connection. A page built from an older bundle than `buildId` reloads itself. */
    | { type: "hello"; bootId: string; buildId: string }
    /** The page fell too far behind to replay what it missed, so it refetches everything. */
    | { type: "resync" }
    /** A review's commits changed: a commit, an amend, a rebase, a fetch. */
    | { type: "reviewChanged"; reviewId: string }
    /** The list of reviews changed. */
    | { type: "reviewsChanged" }
    /** Reviewed marks changed in a repository, from this page or another window. */
    | { type: "marksChanged"; repositoryKey: string }
    /** A commit's guide started, finished or failed. */
    | { type: "guidesChanged" }
    /** A commit's screens were asked for, moved to another stage, finished or failed. */
    | { type: "screensChanged" }
    | { type: "settingsChanged" }
    /** An action for pull requests was registered or removed with `chapters action`. */
    | { type: "actionsChanged" }
    /** A note was written, changed, sent or removed, or a question in one was answered. */
    | { type: "notesChanged" }
    /** Claude's changes for a review's notes started, moved on, finished, failed, were pushed or discarded. */
    | { type: "changesChanged" }
    /** A ticket was moved to another state from a page here. */
    | { type: "ticketsChanged" }
    /** Linear or GitHub started refusing requests because its limit is reached. */
    | { type: "limitsChanged" }
