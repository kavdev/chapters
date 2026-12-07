---
name: chapters
description: Open a commit-by-commit code review in Chapters for a pull request, a branch or a range of commits, and give the user the link to it. Use whenever the user runs /chapters, asks to review a PR or a branch commit by commit, says "open this in Chapters", "give me a review page", "let me read the diff", "show me this by commit", or when you hand over a pull request or a finished branch the user will want to read, even if they don't name Chapters. Also writes the recipe Chapters needs to take a repository's screens: use for /chapters recipe, "write a screens recipe", "set up screens for this repo", or when Chapters says the repository has no recipe yet.
---

# Chapters

`/chapters [PR number | branch | BASE..HEAD]` (default: the current branch)

`/chapters recipe` writes the repository's screens recipe instead: see [Write a screens recipe](#write-a-screens-recipe).

Chapters is the user's own review tool. It shows a change one commit at a time (a commit is a "chapter"), keeps track of which files are reviewed in each, and runs as a local server on this machine. Your part is to open the right review and hand over the link. The reading happens in the page.

## Open a review

Run this from inside the repository, in any worktree:

```bash
chapters open <target> [--base <ref> | --root] [--title <text>]
```

| Target                  | What is reviewed                                                                                                                                               |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `6970` or `#6970`       | That pull request. Its head is fetched; nothing is checked out.                                                                                                |
| `feature/x`, or nothing | That branch, or the current one, against the remote's default branch. `--base <ref>` compares with something else, such as a stacked parent or an epic branch. |
| `A..B`                  | The commits of `B` that `A` doesn't have.                                                                                                                      |
| `main --root`           | A branch from the repository's first commit.                                                                                                                   |

The command starts the server if it isn't running and prints:

- **Open**: the link to the review, for a browser on this machine.
- **Away**: printed only on a machine linked to the hub with `chapters tunnel`. It is the same review through the hub, which opens on the user's phone and on any other machine as well.

Give the user the Away link when it is printed, and the Open link otherwise, as a markdown link named after the review: `[Chapters: #6970 Made the list filters remember their choice](https://chapters.example.com/<machine>/#review=…)`.

Opening the same target again returns the same review, with its reviewed marks. A pull request's review follows GitHub by itself while its page is open: new commits show up within half a minute of a push.

## Answer a note

When a note asks a question, or you want the user to read your answer beside the code it is about, put it under the note instead of only in the chat:

```bash
chapters note reply <note id> <<'EOF'
The answer, in Markdown. Point at code as `path:line` and at a commit by its short SHA.
EOF
```

`--body-file <path>` reads the answer from a file instead. The id is the one in brackets after the note in the message. The command prints links that lead to the note in the review, Open and, on a machine linked to the hub, Away; give the user the Away link when there is one, and the Open link otherwise, when you mention the reply. Keep a reply to what that note is about: one note, one topic. Work that a note asks for (a fix, a fold, a reword) is still done in the branch; the reply says what you did or why you didn't. The user may answer under your reply, and that answer comes back to you in the next "Review notes on …" message, with the thread so far.

## Write a screens recipe

"Take screens" in a review shows a commit's UI before and after it, and needs a recipe for the repository: how to start its app, sign in to it and clean up after it. When the user runs `/chapters recipe`, or pastes it from the dialog that says the repository has none yet, or from a failed run with its error details, read [recipe.md](recipe.md), beside this file, and follow it. It ends with `chapters screens check`, which tries the recipe without spending usage.

## What the page does

Enough to answer the user's questions and to point at the right thing:

- **Reviewed marks** belong to the content of a file's diff in a commit, not to the commit's SHA. After a rebase or a fixup folded into a commit, files whose diff is unchanged stay reviewed, and changed ones are flagged with what changed since.
- **Guides** group a chapter's files and call out what needs a close look. They are written on request from the page and spend the user's Claude usage, so don't start one on the user's behalf.
- **Screens** show how a chapter changes the app's UI: screenshots of the same screens with the commit and at its parent, in a band under the guide. A run starts the app twice and has Claude find the screens, so it takes minutes and spends the user's Claude usage. Like a guide, it is asked for from the page, so don't start one on the user's behalf.
- **Pull request overview** (`O`, in a review of a pull request): the description, the checks, the reviews and the comments, as GitHub has them now. Its Approve button approves the pull request as the user, after a confirmation. Approving is the user's call, so don't do it for them. The other actions beside it are the ones the user registered with `chapters action add`: each copies a command, such as a skill of yours, for the user to paste into your thread.
- **Notes** are the user's private remarks on lines, files and commits. They reach you as a message headed "Review notes on …", grouped by chapter, each with its file, lines and code, and its id in brackets (`[note 3f2a9c1b2d4e5f60]`). A note may be about the code or about the commits themselves ("fold this into chapter 2", "reword this commit"); a chapter it names is a commit, listed in the message by number, SHA and subject. An entry headed "Question:" is something the user already asked Claude in the page, with the answer they got. Under a note, "Claude replied in the page:" quotes what Claude, run read-only in the page, told the user about the note, with the options it offered when there was a choice to make; "My decision (option N):" is the option the user picked, and is the instruction to follow for that note; "My reply:" is what the user typed.
- **Story** follows one file through every chapter that changes it. **Search** (`/`) looks through the whole repository as it was at the open commit.
- The page updates by itself when the branch changes. A commit rewritten while it is being read stays on screen until the user presses Update.

## When it doesn't work

- `chapters status` says whether the server is up. `chapters start` starts it, and `chapters restart` picks up a rebuilt page or changed server code.
- "The page has not been built yet": run `npm run build` in the Chapters checkout, then `chapters restart`.
- A pull request that won't open is usually `gh` not being signed in, or the repository's remote not being reachable. The error says which.
