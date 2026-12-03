# Write a screens recipe

`/chapters recipe`, run inside the repository whose app it is for.

"Take screens" in a review shows how a commit changes the app's UI: Chapters starts the app at the commit and at its parent, and takes screenshots of the same screens on both sides. It can only do that in a repository that has a **recipe**: a JSON file that says how to start the app, sign in to it and clean up after it. Your job here is to write that file with the user, prove that it works, and hand it over. Most of a recipe is answers only the repository or the user has, so expect to read first and ask second.

A recipe is kept on this machine, outside the repository. `chapters screens recipe` prints where this repository's goes and whether one is there. Scripts the recipe runs go in the same folder.

## What a run does with it

Knowing this is what lets you write commands that hold up.

1. Chapters checks the commit out in a **new worktree** in its own data directory. It has only what git tracks: no installed packages, no `.env`, no build output, nothing git ignores.
2. `setup` runs there, then `start`, which must keep running and serve the app on `$CHAPTERS_PORT`.
3. Chapters asks for the `ready` path until it answers below 500, then runs `login` and gives the cookies it prints to a browser.
4. The screenshots are taken. The app is stopped: everything `start` started is sent a terminate signal, and is killed ten seconds later if it is still there.
5. The same worktree is moved to the commit's parent (`git checkout --force`), and `setup`, `start` and `login` run again on the same port.
6. `teardown` runs once at the end, also after a failure or a stop, and Chapters removes the worktree.

So `setup` runs twice in a run, on two different commits, and the second time in a folder the first one already prepared. The user's own dev servers and dev database are probably running the whole time.

Every command runs in the user's login shell (`$SHELL -lc`) in the worktree, with its output in the run's `app.log`, and gets:

| Variable                 | What it holds                                                     |
| ------------------------ | ----------------------------------------------------------------- |
| `CHAPTERS_PORT`          | The port the app must serve on. The same on both sides.           |
| `CHAPTERS_SIDE`          | `after` for the commit, then `before` for its parent.             |
| `CHAPTERS_RUN_ID`        | A fresh id for the run. Use it to name whatever the run creates.  |
| `CHAPTERS_CHECKOUT`      | The worktree the app runs from.                                   |
| `CHAPTERS_MAIN_CHECKOUT` | The repository's main checkout, for a `.env` or packages to link. |
| `CHAPTERS_RECIPE_DIR`    | The recipe's folder, where its scripts are.                       |

## The recipe

```json
{
    "setup": "$CHAPTERS_RECIPE_DIR/setup.sh",
    "start": "npm run dev -- --port $CHAPTERS_PORT",
    "ready": { "path": "/login/", "timeoutSeconds": 300 },
    "login": "$CHAPTERS_RECIPE_DIR/login.sh",
    "teardown": "$CHAPTERS_RECIPE_DIR/teardown.sh",
    "hideSelectors": ["#djDebug"],
    "notes": "A field-service app. Signed in as the owner of Acme Plumbing. Jobs are at /jobs/."
}
```

Only `start` and `ready` are required. `viewports` (`desktop` and `phone` sizes) and `deviceScaleFactor` have defaults that rarely need changing. The README's "Screens" section in the Chapters checkout has every field.

## 1. Read the repository

Find out what you can before asking anything:

- How the app starts from a clean clone: the README, the package scripts, a Procfile, a compose file, a Makefile, and above all the CI workflow, which starts from nothing every time.
- What a fresh worktree lacks, and how the repository already handles that for worktrees (a setup script, a rule in its agent instructions, an `.env.example`).
- Which processes a page needs: the web server alone, or also an asset builder, a worker, a second service. Which of them take a port, and from where.
- How the tests or the seed data make a user and a signed-in session.
- What the app shows that differs between two loads of the same page: a debug toolbar, clocks, relative dates, random ids, avatars from another site.

## 2. Ask the user what is left

One round of questions, each with the answer you would pick and why. These are the ones a repository rarely answers by itself:

- **Data.** Which database, and with what in it? The two sides are different commits and can differ by a migration, so they can't share one database, and the run must not touch the one the user develops against. The usual answer is a copy for each side, made from a template or a seed and named after `$CHAPTERS_RUN_ID` and `$CHAPTERS_SIDE`, which `teardown` drops. Both sides then start from the same rows, which is also what keeps a difference in data from showing up as a difference in UI.
- **Who is signed in.** Which user, in which account or company, with which role. It has to exist in the data on both sides, and it decides what Claude can reach.
- **What to leave off.** Processes a page can do without (a worker, a mailer), and anything that reaches a real third party. A run must not send mail or charge a card.
- **Packages.** Link the installed packages from the main checkout, which is fast and wrong for a commit that changes the lockfile, or install each time, which is slow and right. A check of the lockfile in `setup` that links when it matches and installs when it doesn't gets both.
- **What Claude should know.** What the app is, where the data worth opening is, what a reviewer would look at first.

## 3. Write it

- **`setup`** is safe to run again in a folder it already prepared, and quick when there is nothing to do. It links or installs packages, links the `.env`, builds what `start` doesn't build, and makes and migrates this side's database.
- **`start`** is one command that stays in the foreground. For several processes, write a script that starts them and waits on them; they are all stopped with it. Anything else that needs a port gets one worked out from `$CHAPTERS_PORT`, never a fixed one, which the user's own servers may hold.
- **`ready`** is a path that answers only once the app can serve a real page. A health endpoint that is up before the assets are built makes the first screenshot a broken page.
- **`login`** prints a JSON array of `{ "name", "value" }` cookies on standard output and nothing else there; send every other line to standard error. Make the session through the app's own code (a management command, a script against its session store), not by driving the sign-in page. The cookies are set for `localhost` on every path.
- **`teardown`** works whatever state the run stopped in: it drops what the run made if it is there and does not fail if it isn't. It cleans up for both sides.
- **`hideSelectors`** lists what differs between two loads. Hidden elements are hidden on both sides.
- **`notes`** is given to Claude as written. Say who is signed in, where things are, and what not to press.
- Keep secrets out of the recipe: link the `.env` instead of copying values from it, and never print them.

## 4. Try it

```bash
chapters screens check [--path <path>]
```

It runs the recipe as a real run would, at the checked-out commit and then at its parent, without Claude and so without spending usage, and takes a screenshot of one page on each side: the `ready` path, or `--path`. It takes as long as starting the app twice. It prints each step, and on a failure which command failed, with the end of `app.log`. Run it from the repository, on a commit whose parent is an ordinary one.

- Fix what it reports and run it again. After two failures at the same step, stop and tell the user what blocks it.
- Open both screenshots and look at them. They should show the app signed in, on the same page, looking alike. Check a page with real data on it with `--path`.
- When it passes, run it once more. A second pass shows that `teardown` left nothing behind that the next run trips over.
- Then confirm nothing leaked: `git worktree list` shows no worktree of Chapters', no process of the app is still running, the databases it made are gone, and the user's own dev database and servers are as they were.

## 5. Hand it over

Tell the user where the recipe and its scripts are, what each command does in a sentence, what you assumed, and what you left off. Then they can press "Take screens" on a chapter that changes the UI. That first real run spends their usage and is theirs to start.

## Fix a recipe after a failed run

When `/chapters recipe` comes with a failed run (a commit, an error and the path of the run's `app.log`), the recipe exists and one of its commands failed on that commit. Fix it instead of writing a new one:

1. Read the whole log. Each command starts with a line such as `$ setup (after): npm ci`, so the last of those lines says which command failed and on which side; the lines after it say why.
2. Work out whether the recipe is wrong for every commit, or only for this one, such as a commit that changes the lockfile, a migration or how the app starts.
3. Fix the recipe or its scripts.
4. Prove it as in [4. Try it](#4-try-it), on the commit that failed: make a worktree of your own at it (`git worktree add --detach <a temporary folder> <commit>`), run `chapters screens check` from there, and remove the worktree after. Then run it once more from the repository's own checkout, so the fix holds for other commits too.
5. Tell the user what failed, what you changed, and that "Try again" on the chapter runs it again.

## Rules

- Never stop, restart or reconfigure the user's own servers, and never write to the database they develop against.
- Ask before installing anything outside the worktree or changing anything in the repository itself. A recipe needs neither as a rule.
- Don't start a screens run for the user. `chapters screens check` is the only thing you run.
