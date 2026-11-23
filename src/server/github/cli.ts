/**
 * The one call to the GitHub CLI that every other file of this folder goes through, and the login of the user it
 * is signed in as.
 */

import { runGitHubCli } from "../git/run"
import { dataDirectory } from "../paths"

/**
 * The GitHub CLI is given a pull request by its URL, which names the repository too, so it can run from any
 * directory. A review can outlive the worktree it was opened from, and this must not depend on one.
 */
export async function gh(args: readonly string[]): Promise<string> {
    return runGitHubCli(dataDirectory(), args)
}

let viewerLogin: Promise<string> | undefined

/** The signed-in GitHub user's login, asked once per server run. */
export function readViewerLogin(): Promise<string> {
    viewerLogin ??= gh(["api", "user", "--jq", ".login"]).then((output) => output.trim())
    viewerLogin.catch(() => (viewerLogin = undefined))

    return viewerLogin
}
