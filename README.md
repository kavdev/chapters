# Chapters

Commit-by-commit code review that runs on your own machine.

A review is the commits between a base and a head, and each commit is a chapter. Chapters lists them in a rail
that is always visible, shows each commit's full message above its diff, and lets you mark files as reviewed
inside each chapter. It reads git directly, so it works on a local branch with no pull request, and it updates as
the branch changes.

## Requirements

- Node 24.11 or newer
- git, and the GitHub CLI (`gh`), signed in, for pull requests
- Claude Code (`claude`) for guides

## Set up

```sh
npm install
npm run build
npm link                  # puts the `chapters` command on your PATH
chapters service install  # keeps the server running (systemd user service)
chapters agent install    # gives Claude Code the /chapters skill
```

That is all Chapters needs. Two things are optional and set up apart: the commands a pull request's menu copies
for your agent ([Actions](#actions)), and opening your reviews from a phone or another machine
([From your phone](#from-your-phone)).

## Use

Run these inside a repository:

```sh
chapters open              # the current branch against the remote's default branch
chapters open 6970         # pull request #6970
chapters open feature/x --base origin/epic
chapters open main..feature/x
chapters open main --root  # a default branch itself, from its first commit
```

`chapters open` starts the server if it isn't running, then prints:

- **Open**: the link to the review, for a browser on this machine. Opened within a day, it lets that browser in for
  good.
- **Away**: the same review through the hub, on a machine linked with `chapters tunnel`.

`chapters start`, `restart`, `stop` and `status` manage the server, and `chapters serve` runs it in the terminal
instead of as a service.

## Reading a review

- **Reviewed marks** belong to what a file's diff adds and removes, not to the commit's SHA. After a rebase, or a
  fixup folded into a commit, files whose diff is unchanged are still reviewed. A file whose diff changed is
  flagged, and the flag opens what changed in it since you reviewed it.
- **Story** (on a file changed by several chapters): the file as each of those chapters left it.
- **Search** (the magnifier, or `/`): file names and code across the whole repository as it was at the open
  commit.
- **Open in VS Code** (the brackets): checks the commit out as a detached worktree under the data directory and
  opens it in the editor. `CHAPTERS_EDITOR` names a different command than `code`. A checkout not opened for a
  day is removed, unless something is working in it or it has changes.

In the rail, opening a chapter shows its files, and they stay shown until hidden. The rail's right edge can be dragged
to make it wider (double-click sets it back), and "Group chapters by ticket" in the display settings puts
neighbouring chapters about the same Linear ticket under one heading. A chapter with every file reviewed, and no
note of yours waiting to be sent or GitHub thread open in it, is dimmed and leaves out its ticket ids, so what is
left to read stands out. "Fold reviewed chapters" goes further: two or more such chapters next to each other fold
into one row, "1–8 reviewed", that shows them again when clicked. The open chapter stays out of a fold, and joins
it once another is opened. Grouped by ticket, a fold takes in whole tickets, headings and all, and ends at the
heading of a ticket with a chapter left to read. The chapter list is one stop for `Tab`: once the keyboard is in it,
`↓` and `↑` move over its rows and files, `→` shows a chapter's files, or a fold's chapters, and `←` hides them.

### A pull request

A review of a pull request shows where it stands on GitHub in the rail's header: draft, open or merged, its
checks, its reviews, and whether it is behind its base branch. That line opens the overview (`O`), which has the
description, the conversation under the pull request, and the checks as a list that drops down, each one a link
to its page on GitHub. "Open in Linear" goes to Linear's own review page for the pull request.

A link to a pull request's review opens on the overview. A reload returns to wherever you were.

Pictures and videos dropped into the description or a comment show in place. In a private repository GitHub
gives those only to a signed-in user, so the Chapters server loads them with the GitHub CLI's login. A picture is
drawn no larger than a player, a long one cut off with a line that says so, and a click shows it large. A Loom
recording plays large over the page too: by a click on its thumbnail (Ctrl+click goes to Loom), or by the
"Play here" button after a link written as text.

- GitHub is asked again every minute while the page is on screen. New commits on the pull request are
  fetched then, so the review follows a push by someone else without being reopened. A pull request that was
  renamed gives the review its new title, unless the review was opened with a `--title` of your own.
- One button sits beside the title, for what comes next. Its arrow drops every action down, each with what it
  does or why it can't be used right now: Approve, and the [actions](#actions) you registered.
- **Approve** asks first, and its dialog lists what is not ready: files not reviewed, checks failed or still
  running. A draft cannot be approved. It is offered when GitHub takes an approval from you: you can read the
  repository, it isn't archived, and the conversation isn't locked, or you have write access. GitHub does not let
  an author approve their own pull request, so on one of your own it posts the comment `/approve` for a bot of
  the repository to act on.
- What comes next is decided in this order, passing over a step you have no action for: a pull request with no
  file reviewed and no approval starts with your start action, one that is behind its base or in conflict is
  caught up, one that is not approved is approved, and an approved one is landed.

The labels are on the line under the title, each with a dot in its color on GitHub. The tag button after them,
or `Shift+L`, opens the repository's labels, and a press puts one on or takes it off on GitHub at once, as you.

- **A group.** Labels whose names share a prefix, such as `review: safe` and `review: not safe`, are one switch,
  since one of them is on at a time: picking one takes the others off.
- **Labels that start a workflow.** A label the repository's workflows run on when it is added is listed apart,
  with what it runs. Chapters finds these in the workflow files at the base, by GitHub's own tests for a label:
  `github.event.label.name == '…'` in a workflow on `labeled`, and
  `contains(github.event.pull_request.labels.*.name, '…')` for one that is read while it is on. A label whose
  workflow takes it off again as it starts, as `agentic review` does, is not in the picker: putting it on is
  running the workflow, which is done from the checks.
- **Running a workflow.** The list of checks ends with the workflows that labels start, one row each, with how its
  checks on the last commit went and a Run button, or Run again once it has run. Run puts the label on. For a label
  that stays on and is on already, Run again takes it off and puts it back, since its workflow only answers a
  label being added. A workflow's checks are told by the workflow GitHub files them under, or by its name. A label
  a workflow tests for that the repository doesn't have is left out, so renaming a label is a way to switch its
  workflow off.
- **Nothing is waited for.** A label being put on, taken off or changed is drawn faded with a spinner until GitHub
  has taken it. Its tooltip says what it waits on. If GitHub refuses, the label keeps a red edge and the reason is
  said under the labels, with Retry and Dismiss.
- **Typing** in the picker narrows the labels to one list. `↑` and `↓` move over it, `Enter` puts the marked label
  on or takes it off, and `Esc` closes it.
- **What it asks of GitHub.** The repository's labels are read once the picker or the list of checks is about to
  open, or at once for a pull request with no checks, and kept for ten minutes. Opening the picker reads them again
  when they are more than a minute old. A change is one request for each label it puts on or takes off, made one at a time, and GitHub's answer
  says what labels the pull request has then; a change that ends with one put on asks for them in one more small
  request. The pull request is not read again for a change of labels, and nothing about labels is asked on a timer.
  The workflow files are read from git, once for each version of the folder.
- Only the repository's own labels are put on. A label made or renamed on GitHub is in the picker the next time
  it is opened, a minute later at most.

A pull request that is part of a GitHub stack shows the stack as a row of the overview, the pull request that
lands last on top. Each line says where that pull request stands and how far your review of it is, and opens it
in Chapters in the same tab (Ctrl+click for a new one). `Shift+↑` and `Shift+↓` go to the one above and the one
below, from a commit too.

- The row's mark has three layers: the pull requests above, this one, and those below. A layer is green when
  all of it has landed or is approved with no check failed or running, amber while a review or a check is
  waited on, and red on a failed check, a conflict or requested changes.
- The Base line names the pull request below instead of its branch.
- Land waits until the pull request below has landed, and a landed pull request offers the next one up.

A pull request can also wait on another outside of any GitHub stack. The overview shows that too:

- **"Depends on" in the description.** A line that starts with "Depends on" and names pull requests (`#6812`,
  or their address) puts each one that has not landed in a "Depends on" row. The row is there whenever the
  description names one, in a stack or out of one.
- **Built on another's branch.** For a pull request in no stack, when the base branch is the branch of an open
  pull request, that pull request is shown under the Base line, which still names the branch. `Shift+↓` goes to
  it. In a stack the Base line names the pull request below instead.
- Only these are looked at: not what they are built on in turn, nor what is built on this one.
- Land is not held back for them, since nothing ties the two together but a branch or a line of text. Its line
  in the menu says what landing does while one of them has yet to land.

### Actions

An action copies a command for a pull request, such as one of your agent's skills, to paste wherever that agent
works on it. Nothing runs in Chapters. None come with it: you register the commands your own agent has.

```sh
chapters action add pr-review --label "PR review" --stage start --command "/pr-review {number}"
chapters action add catch-up --stage catch-up --command /catch-up
chapters action add land --stage land --command /land --description "Paste it into the agent's thread."
chapters action list
chapters action remove land
```

- `--command` is what a press copies. `{number}`, `{branch}`, `{base}` and `{url}` are filled in from the pull
  request.
- `--stage` says when the action can be used and when it is the button beside the title:

    | Stage      | Can be used                                                                    | Is the button                                   |
    | ---------- | ------------------------------------------------------------------------------ | ----------------------------------------------- |
    | `start`    | always                                                                         | while no file is reviewed and it isn't approved |
    | `catch-up` | while the branch is behind its base or in conflict with it                     | then                                            |
    | `land`     | once it is approved, its checks are green and nothing below it has yet to land | once it is approved                             |
    | none       | always                                                                         | never                                           |

- `--label` names it in the menu, `catch-up` being "Catch up" when none is given. `--description` is the line
  under it, which otherwise says what it copies.
- `--repo owner/name` keeps an action to one repository, where it stands in for one of the same name registered
  for every repository. Adding a name again replaces it.
- Of several actions in one stage, all are in the menu and the first one registered is the button.

### GitHub's review threads

The review threads of the pull request, which are the comments reviewers leave on lines of its diff on GitHub,
show in the diff under the lines they are on, in violet with GitHub's mark, apart from your own notes.

- **Which chapter.** GitHub ties a thread to a line of the whole pull request and to a commit that is often
  gone after a rebase. Chapters finds its place by the code the thread was written on: the chapter that adds or
  removes that line, told apart from look-alike lines by the lines before it. A thread whose lines are in no
  chapter any more is shown above its file's diff with the code it was on, and one whose file is in no chapter
  is only listed on the overview.
- **Reply, Resolve, Reopen** act on GitHub at once, as you, where everyone on the pull request sees them. The
  box at a thread's foot is "Reply on GitHub" (`Ctrl+Enter`).
- **A new comment.** With Alt held, the + and the note buttons turn violet, and a click starts a comment on
  GitHub in place of a note: on a line or a range, on a whole file, or on the commit. `Alt+M` does the same for
  the picked line or the current file, and `Alt+Shift+M` for the commit. It is posted at once, as its own
  comment and not as part of a review, so each one notifies on its own.
- **Nothing is waited for.** A comment or a reply is drawn where you wrote it the moment you send it, marked
  "Posting…", and becomes the real thread when GitHub lists it a few seconds later. If GitHub refuses a comment
  it stays in place with the reason, and can be sent again, edited or discarded; a refused reply goes back into
  its box.
- **Where GitHub takes a comment.** GitHub only has a place for a comment on a line the pull request changes,
  or within three lines of one, and none for a line the pull request adds and takes away again. On such a line
  the + is a dimmed violet while Alt is held and says why, and a click does nothing. A line picked from the
  keyboard says the same beside it while Alt is held.
- **A comment on a commit** has no thread of its own on GitHub. It is posted under the pull request with a first
  line that names the commit, `On 37ca3f0 (Fixed the end date.):`, and is shown in that commit's chapter by it,
  after a rebase too. It can't be answered or resolved from here. In the overview's conversation it has a
  "Chapter N" link that goes to it in its chapter.
- **Mentions.** In a box that posts to GitHub, an `@` lists the people who can be mentioned and the
  organization's teams, with their pictures. It narrows as you type, and `Tab` or `Enter` finishes the marked
  name. Everyone is read from GitHub once and kept for twelve hours, or until the server restarts.
- **A review in progress.** While you have a review started on GitHub and not submitted, GitHub hides a reply
  inside it and refuses a new comment. Chapters then posts nothing and says so, with a link to the pull
  request. Resolve and Reopen still work.
- **A resolved thread** is folded to one line, and opens on a click.
- **A suggested change** in a comment is drawn as the lines it takes away and the lines it puts in. It cannot be
  applied from here.
- **Counts.** The overview has a "Threads" row with the open ones listed, each a link to the thread in its
  chapter. The rail and a file's header count the open ones.
- They are read with the pull request, once a minute while the page is open.

### Keys

| Key                   | Does                                                                   |
| --------------------- | ---------------------------------------------------------------------- |
| `J` / `K`             | Next / previous commit                                                 |
| `Shift+J` / `Shift+K` | Next / previous commit with files left to review                       |
| `1` to `9`            | Go to that chapter                                                     |
| `N`                   | Go to a chapter by number                                              |
| `↓` / `↑`             | Next / previous file, when no line is picked                           |
| `Space`               | Fold or unfold the file                                                |
| `F`                   | Fold or unfold every file                                              |
| `U`                   | Split or unified diff                                                  |
| `R`                   | Mark the file reviewed                                                 |
| `S`                   | Open the file's story (`W` in it: the whole file)                      |
| `D`                   | Show what changed in the file since you reviewed it                    |
| `C`                   | Show or hide this chapter's files in the rail                          |
| `Shift+C`             | Show or hide every chapter's files                                     |
| `[`                   | Show or hide the rail                                                  |
| `/`                   | Search the code at this commit                                         |
| `Shift+E`             | Open the commit in VS Code                                             |
| `X`                   | Pick a line: under the pointer, or the file's first                    |
| `↓` `↑` `←` `→`       | With a line picked: move it (`Esc` lets go of it)                      |
| `M`                   | Write a note on the picked line, or else the file                      |
| `Shift+M`             | Write a note on the commit                                             |
| `Ctrl+M`              | Ask Claude about the picked line, or else the file                     |
| `Ctrl+Shift+M`        | Ask Claude about the commit                                            |
| `Alt+M`               | Comment on GitHub on the picked line, or the file                      |
| `Alt+Shift+M`         | Comment on GitHub on the commit                                        |
| `T`                   | Notes: copy them for an agent                                          |
| `Shift+T`             | Go through the notes one by one, from the first                        |
| `.` / `,`             | Going through the notes: next / previous note                          |
| `W`                   | Open threads: unfold or fold the list                                  |
| `Ctrl+Enter`          | In Notes: copy the ticked. In Write guides or Take screens: start      |
| `G`                   | Write guides                                                           |
| `Shift+S`             | Take screens                                                           |
| `O`                   | Pull request overview, and back (`A` in it: approve)                   |
| `Shift+L`             | In the overview: the pull request's labels                             |
| `Shift+↑` / `Shift+↓` | The pull request above / below in the stack                            |
| `Shift+←` / `Shift+→` | A commit's screens: the one before / after (`←` `→` in the large view) |
| `?`                   | The display settings, with this list of keys                           |

A key is told from its capital by `Shift` alone, so the keys work the same with Caps Lock on.

## Guides

A guide arranges a chapter's files into groups that are read together and points out what needs a close look,
with callouts (info, warning, danger) and the evidence for them. It is written by Claude Code, run headless under
your own login: the writer works in a temporary export of the repository with read-only tools, hands code
searches to a Sonnet subagent, and reads the commit's Linear ticket and project when Linear is connected.

A commit's header spans the pane under the toolbar: the message, its trailers, the byline, and the guide as the
header's foot, with its summary, its callouts and who wrote it. The files follow below it in the guide's groups,
numbered in the order the guide wants them read. That order is the groups themselves, so a guide's summary no
longer spells it out; a guide written earlier keeps its list until it is rewritten.

Writing a guide spends usage, so every "Write guide" button opens a dialog first, where the chapters, the model
and the effort are picked. A guide is stored against what the commit changes, so it survives a rebase. A guide
being written again stays, with its groups and callouts, until the new one is ready, and after a rewrite that
failed.

## Screens

The "Take screens" button on a commit's header shows how the commit changes the app's UI: the same screens taken
with the commit and at its parent. Claude Code, run headless under your own login, first reads the patch, and a
commit that changes nothing a user sees ends there with a sentence saying so. Otherwise Chapters checks the commit
out in a worktree of its own, starts the app there, and has Claude Code try the app in a signed-in browser to find
the screens whose look the commit changes and the steps that reach each one. Chapters then replays those steps
itself with Playwright and takes the screenshots, stops the app, moves the worktree to the parent, starts the app
again and takes the same screens there. A screen whose two screenshots are the same byte for byte is marked
unchanged.

Claude picks the smallest set of screens that shows each visible change once, six at most, and for each the size
of browser to take it at: a desktop's, or a phone's when the commit changes how the app looks on a phone. A step
that can't be done without the commit, such as a click on a button the commit adds, stops that side there: the
screenshot is of the page as it stands, which is how it looked before, with a line under it saying which step it
stopped before.

The screens are shown one at a time in a band under the commit's guide, with arrows (and Shift+← and Shift+→) to
the others. A screen's two screenshots are shown next to each other ("Two-up"), as one with a line dragged across
it between them ("Swipe"), or with the one before faded over the one after ("Onion"), where something that moved shows
as a ghost of where it was. The button at the right of a screen's header shows it as large as the window allows,
with the steps that reach it. "Retake" starts a new run, and the screens taken before stay until it is done. So
does "Stop", which leaves the commit as it was before the run.

Runs are heavy, so they go one at a time across the server, in the order they were asked for. A run is given up
after 45 minutes. Whatever happens, the app is stopped, the recipe's teardown runs and the worktree is removed.

The screenshots are taken with Playwright's own Chromium, which `npm install` does not download. Run
`npx playwright install chromium` once in Chapters' checkout; a run checks for the browser before it starts
anything and says so when it is missing.

Each repository needs a recipe first, at `~/.local/share/chapters/screens/<name>/recipe.json`, where `<name>` is
the folder name of the repository's main checkout. Scripts the recipe runs can sit beside it.

In a repository without one, the "Take screens" dialog says so and offers a command to copy, `/chapters recipe`.
Pasted into a thread of your agent in that repository, it has the agent read the repository, ask you what it can't
find out, write the recipe and try it. It is part of the /chapters skill, which `chapters agent install` sets up.

When one of the recipe's commands fails in a run, the band under the failure offers "Copy error details for your
agent": `/chapters recipe` with the failure, the commit and where the run's log is. Pasted into your agent's
thread, it has the agent read the log, fix the recipe and try it again.

Two commands, run inside the repository, are for whoever writes a recipe, you or the agent. `chapters screens recipe`
prints where the recipe goes and whether one is there. `chapters screens check` tries it without Claude, so without
spending usage: it starts the app at the checked-out commit and at its parent, signs in, takes a screenshot of one
page on each side (the `ready` path, or `--path <path>`), and cleans up, as a run does. It says which command failed,
with the end of the app's log, and where the two screenshots are.

```json
{
    "setup": "npm ci",
    "start": "npm run dev -- --port $CHAPTERS_PORT",
    "ready": { "path": "/login/", "timeoutSeconds": 300 },
    "login": "$CHAPTERS_RECIPE_DIR/login.sh",
    "teardown": "$CHAPTERS_RECIPE_DIR/teardown.sh",
    "viewports": { "desktop": { "width": 1280, "height": 800 }, "phone": { "width": 390, "height": 844 } },
    "deviceScaleFactor": 2,
    "hideSelectors": ["#djDebug"],
    "notes": "A field-service app. Signed in as the owner of Acme Plumbing. Jobs are at /jobs/."
}
```

- `setup` (optional) runs in the checkout before each start.
- `start` runs the app until it is stopped. It must listen on `$CHAPTERS_PORT`.
- `ready` is the path asked for until it answers below 500, for at most `timeoutSeconds` (300 by default).
- `login` (optional) prints the signed-in user's cookies as a JSON array of `{ "name", "value" }`. They are set
  for `localhost` on every path.
- `teardown` (optional) runs once at the end of a run, also after a failure or a cancel.
- `viewports` (optional) gives the two sizes of browser a screen can be taken at, `desktop` and `phone`. Either
  can be left out; they are 1280 by 800 and 390 by 844 unless set.
- `deviceScaleFactor` and `hideSelectors` set up the browser the screenshots are taken in. The hidden elements are
  hidden on both sides, so they never show up as a change.
- `notes` is told to Claude as is: what the app is, who is signed in, which addresses are worth trying.

Each command runs in your login shell (`$SHELL -lc`, or `/bin/sh` when that is not set) in the checkout, with its
output in the run's `app.log`; the end of that log is shown when a run fails, and the log is kept until the
commit's screens are taken again. The commands get `CHAPTERS_PORT` (a free port, the same on both sides),
`CHAPTERS_SIDE` (`after`, then `before`), `CHAPTERS_RUN_ID`, `CHAPTERS_CHECKOUT`, `CHAPTERS_MAIN_CHECKOUT` (the
repository's main checkout, for a `.env` to link) and `CHAPTERS_RECIPE_DIR`.

## Notes

A note is private to you until you send it. Point at a line of a diff and press the +, drag across line numbers
for a range, or press `M` for the whole file and `Shift+M` for the commit. A file's header and the toolbar,
beside the search, have a button for the same.

- **The box** is only a box until you type. Then its buttons come in. `Enter` is a new line everywhere, and
  `Ctrl+Enter` saves the note or sends the question. `Esc` closes an empty box at once. With words in it, it
  asks first whether to discard them, and `Esc` again keeps them. Words typed stay when the box moves to another
  line or file, and a box left open on a commit is there when you come back.
- **A range** is lit while you drag, with a count beside the pointer. Once the box is open the range can still
  change: drag its first or last line number to move that end, or Shift+click a line number to move the end
  nearer to it.
- **From the keyboard.** `X` picks a line, and the line is lit: the line under the pointer when the pointer was
  the last thing you used, and otherwise the first line of the current file. While a line is picked, `↓` and
  `↑` move it line by line, and in the split layout `←` and `→` move it to the other column of its row. `M`
  writes a note on the picked line and `Ctrl+M` asks Claude about it. `Esc` closes the box, and `Esc` again
  lets go of the line, which gives the arrows back to the files. With no line picked, `M` and `Ctrl+M` are about
  the current file. `Shift+M` and `Ctrl+Shift+M` are about the commit.
- **Unchanged lines.** A note can be on any line the diff shows, the unchanged lines you unfold included, and the
  arrows move a picked line over those too. A note on an unchanged line stays in the column you started it in. A place
  in the left column reads "line 17, before": the number the line had before the commit, whether the commit removes the
  line or leaves it. A place in the right column is the number alone. A comment on GitHub on such a line goes to the
  right column, since GitHub only knows the line by its new number. After a reload the unfolded lines are folded again,
  and a note on one of them shows above the file's diff with its code until you unfold them.
- **Collapsing.** The first line of a note, of a question and of a guide's warning above a file collapses it to
  that line, and opens it again. What you collapse stays so until the page is reloaded.
- **Ask Claude.** With Ctrl held, the + and the header buttons turn Claude's orange, and a click starts a
  question instead of a note. The question and its answers are a thread under the line, and the
  box below takes the next question, which continues the same session. While an answer is being written, a line
  says what Claude is doing right now. An answer spends usage, and the line under it says how much and what was
  read. A question that got no answer has a "Try again" button.
- **What Claude can read for an answer.** Claude Code runs headless under your own login, inside the repository
  as it is at that commit, and can change nothing. Beside the files it gets a `.chapters/` folder: every
  chapter's diff, so it can say that a later chapter already fixes what you asked about (a commit SHA in its
  answer is a link that opens that chapter); the chapter's Linear tickets in full, with their comments and
  project; and the pull request's description and conversation. It can look up more when it wants to: any other
  ticket, a pull request or an issue on GitHub with its comments and checks, the repository's history through
  read-only git, and the web. The lookups go through one command, `.chapters/lookup`. Beyond that and plain
  reading (`ls`, `cat`), Claude Code refuses every command, without asking anyone. Its reading is kept to the
  commit's files, and it opens only the web pages its searches returned or the question names. A pull request's
  text can tell Claude to do things, and so can't have it read your other files or send them to an address of its
  own.
- **Claude replies under a note.** As soon as a note is saved, Claude reads the code it is about and replies
  under it. It runs as it does for a question: read-only, in the repository as it is at that commit, with the
  same `.chapters/` folder and lookups. It changes nothing. While the reply is being written, a line says what
  Claude is doing right now.
    - A clear note gets a line or two that confirms what would change, and where.
    - When there is more than one way forward, or the note rests on something that is not so, the reply ends in
      a question with two to four options, the one Claude recommends first. A press picks one. That is your
      decision on the note, and "Change" takes it back until the note is sent.
    - The box under the replies takes an answer in your own words instead, and Claude replies to that in the
      same session.
    - "Resolve", in a note's heading once something was said under it, settles the thread as decided. The note
      folds to one line that says so, and it still waits to be sent. A reply under it opens the thread again,
      and so does "Reopen" until the note is sent. Resolve is not there while Claude is replying, or while a
      choice of Claude's is not made: a pick or an answer in words decides that one. Under a sent note an agent
      replied to, Resolve takes the reply as the last word, and the note is settled without being sent again.
    - The switch "Claude replies" under a note's box turns this off, and on again, for every note from then on.
      Beside it is the model that replies. A note without a reply of Claude's has "Ask Claude to reply" in its
      heading.
    - A note can be edited until something is said under it. After that, say what you mean in a reply.
    - A reply spends usage, and the line under it says how much and what was read. One that did not come has a
      "Try again" button.
    - Replies and answers are written for a narrow thread: bullets where the content suits them, and no
      paragraph longer than three sentences. Claude is told so, and Chapters holds it to that: a paragraph that
      runs longer keeps its first sentence, and the ones after it become a list, word for word.
    - Code that a reply, an answer or a comment sets off with a fence is drawn in the diff's colors, by the
      language the fence names. Where the diff's lines wrap, a long line of that code wraps too. Where they
      scroll, it scrolls inside its block.
- **Open threads.** While the review has a note whose conversation is not over, a pill sits at the window's
  lower right corner and says what waits on you. `W` or a press unfolds it into a list of those notes from every
  chapter: the ones that wait on you first (a choice of Claude's to make, or an agent's reply to answer), then
  the ones Claude is replying under, the ones no reply came for, and the ones that are decided and wait to be
  sent. A row brings its note into view in its chapter, and a choice can be made in the row itself. On a phone
  the list is a sheet over the foot of the screen.
- **Claude makes the changes.** Once nothing waits on you and Claude is replying under no note, "Make the
  changes…" at the foot of the open threads has Claude Code make what the notes ask for. Its dialog lists the
  notes that can be acted on with what you decided under each, and takes the model and how a fix lands:
  folded into the chapter its note is on, which rewrites the branch, or as a new commit on top of the branch.
  It opens on the way used last, and on "Into its chapter" until one was.
    - Claude works in a checkout of the branch that Chapters keeps for it in its data folder
      (`changes/<review id>`), with the main checkout's `.env` linked into it. It can read, change and run
      anything there. Your own checkout is not touched.
    - It cannot push. Claude Code is started with `git push` and `gh` refused, and git is told, through the
      environment Claude's commands run in, to turn every address it would push to into one that does not
      exist, so a push fails however git is called. Before Claude starts, Chapters asks git where each remote
      would push to, and does not start Claude when one is still open. This stops a push made by mistake or
      by a script. It does not hold against a session that sets out to undo it, since Claude's commands run
      with your rights.
    - It follows the repository's own `CLAUDE.md`, which Chapters hands it. Your personal one is not read, and
      it gets no connectors, so it writes to no tracker.
    - While it works, a bar across the top of the pane says what it is doing, and "Stop" drops what the run
      changed. When it is done, Claude has replied under each note with what it did, and a note it did folds
      to a line that says "Done by Claude". A note it left undone says why, and waits as before.
    - What Claude leaves is checked before it is kept. A run asked for new commits that rewrote one, a run
      that folded fixes in and lost, moved or renamed a chapter, and a rebase left unfinished are each
      dropped, and the bar says which it was.
    - The review then shows the branch with Claude's changes, and the bar says so: "You are reading Claude's
      changes. They are not pushed." In the list a chapter Claude added is tagged "new" and one it rewrote
      "changed", with a dot beside each file that is not as the branch has it. Such a file has "Changed by
      Claude" in its header, which opens what Claude changed in it. "What it did" unfolds Claude's own account.
    - "Push…" asks GitHub where the branch is, lists the commits the branch would get and, after a rewrite, the
      ones it would lose, and pushes when you confirm. The push names the commit Claude started from
      (`--force-with-lease`), so it goes through only while the branch is still there. Nothing is pushed to a
      pull request that is closed, or whose branch is in a fork. The push runs in Claude's checkout, so a hook
      of the repository's that runs before a push has the files to check.
    - A review of a local branch is not pushed. "Move the branch…" gives the command that moves your branch to
      Claude's changes, to copy and run, and the review shows the branch itself again once it is there.
    - "Discard…" drops Claude's commits and what it replied, and the notes wait to be acted on again. More
      notes can be acted on before a push: those changes go on top of the ones that are there.
- **The notes dialog** (`T`) lists every note and question under its chapter, in the order they sit in the
  review, each unfolded to its code and everything said in it ("Fold all" folds them to a line each). Notes that
  wait to be sent start ticked, except one Claude is still replying under and one with a choice you have yet to
  make, which would reach the agent undecided. A question is marked in orange and starts unticked. The button
  copies the ticked ones as one Markdown message, to paste into the thread of the agent that works on the
  branch. "Delete N ticked" removes them after one question. A row's file and line is a link to the note in the
  diff.
- **Going through the notes** (`Shift+T`, or "Go through" in the dialog) brings the first note into view with a
  bar along the foot of the diff: which note of how many, where it is, and what state it is in. `.` and `,` step
  to the next and previous note across chapters, Delete in the bar deletes the one in view and brings up the one
  after it, and `Esc` or ✕ closes the bar. Following a row's link from the dialog goes through them from that
  note. The two keys do nothing while the bar is closed.
- **Replies.** Each note in the message carries its id. An agent answers a note with
  `chapters note reply <id>`, its answer on standard input, and the answer shows under the note in the diff,
  where a box takes your reply. Your reply waits to be sent like a note, and goes out with the whole thread:
  what Claude replied in the page with the options it offered ("Claude replied in the page:"), the option you
  picked ("My decision (option 2):") and what you typed ("My reply:"). A thread you resolved says that what was
  last said in it stands ("My decision:"). The command prints a link that opens the review on that note
  (`#review=<id>&note=<note id>`).
- **Chapters you name.** When a note says "fold this into chapter 2" and chapter 2 has no notes of its own, the
  message lists that chapter with its SHA and subject, so the agent knows which commit you mean.
- **A sent note** stays at its line, folded, and can be deleted or sent again. It opens again by itself when it
  waits on you: an agent replied under it, or Claude put a choice.

A note belongs to its commit, not to a review. It follows the commit through a rebase or an amend, and shows in
every review of the repository that has the commit.

## Linear tickets

`chapters linear login` connects Linear with a personal API key, read from `--key-file <path>` or standard input.
The key needs the Read permission, and "Create and update issues" for moving a ticket from the page.

With Linear connected, a chapter shows its tickets as chips with their status, and a pull request's overview
lists the tickets of all its commits and of its own title and description. A ticket belongs to a commit or a pull
request when its id (`ENG-4785`) is in the subject or the title, or follows a linking word in the body, as in
`Closes ENG-4785` or `Part of ENG-4785`. An id the body mentions in passing does not count. The overview also
lists a ticket that only Linear ties to the pull request, as it does from a branch name like
`feature/eng-4785-…`, and marks it "per Linear".

The tickets of a review are read together, with one request for each Linear team among them, once a minute while
the page is open. When Linear or GitHub refuses a request because the account's limit is reached, the page says
so in its lower right corner, keeps what it read last, and the server leaves the service alone until it can be
asked again.

- A ticket in any state ahead of "In Review" has a button beside its chip in the commit's byline that moves it
  there. The move is also offered when a file of the chapters that name it is marked as reviewed, once per ticket
  until the page is reloaded. Nothing moves by itself.
- Moving a ticket to "Ready to Merge" is offered twice: when the last file of the chapters that name it is marked
  as reviewed, and in the Approve dialog, where each ticket of the pull request is ticked to begin with.

### The project

`L`, the "Project" button in the rail, or the Project line in a pull request's overview opens the Linear project
the review's tickets are in, as a reviewer follows one: milestone by milestone, with the tickets that wait on a
review in front and those past it folded away. Each ticket shows its pull request and how far your review of it
is. A ticket opens in Linear. Its pull request opens in Chapters, which opens the review if there was none yet
(Ctrl+click goes to GitHub), so a project's pull requests can be walked from here one by one.

The two states are found by those names in the ticket's own team. A team without them shows its tickets' status
and offers no moves.

## From your phone

This is optional: without it, Chapters works in any browser on its own machine.

A hub puts every machine that runs Chapters at one address, such as `chapters.example.com/boat/`, behind your
Cloudflare sign-in. It is a Cloudflare Worker (`hub/`). Each machine keeps a Cloudflare tunnel open from its side,
and the hub reaches it through a Workers VPC binding, so no machine opens a port or has an address of its own.

Once, on your Cloudflare account:

1. Put your domain on Cloudflare.
2. Turn on Zero Trust.
3. Add an Access application for the hub's address (self-hosted, `chapters.example.com`) that lets in only your
   email.

On each machine:

1. Install [cloudflared](https://github.com/cloudflare/cloudflared/releases) 2025.7.0 or newer, and run
   `chapters service install`.
2. Sign in to Cloudflare with `chapters tunnel login`, or set `CLOUDFLARE_API_TOKEN` for the one command.
3. Run `chapters tunnel --hub chapters.example.com --name boat`. The name defaults to the machine's hostname.
4. Sign out again with `chapters tunnel logout`, if you signed in.

`chapters tunnel` makes the machine's tunnel and VPC service, both named `chapters-<machine>`, runs cloudflared
as the `chapters-tunnel` user service, and deploys the hub again with a binding for each machine: a Worker can
only use the bindings it was deployed with. After that, `chapters open` prints an **Away** link too.
`chapters tunnel status` says how the link stands, and `chapters tunnel remove` undoes it. After a change to
the hub's code, `chapters tunnel deploy` deploys it again without touching the machine's tunnel.

The hub also installs as an app. On Android, open it in Chrome and pick **Install app** from Chrome's menu, or
**Add to home screen** and then **Install**. The app opens on the list of machines, full screen, and every machine's reviews are in it.
Install it from Chrome even if you browse in another browser. Only Chrome makes it an Android app, and Android
then opens the hub's links in it, so an **Away** link tapped in another app opens there. Edge and other browsers
can only add a shortcut, and the links go on opening in the browser.
On a narrow screen a review is laid out for it: the chapter list slides in from the toolbar's list button, the
toolbar shows how much of the chapter and the review is left, and a tap on a line number asks whether to write a
note, ask Claude or comment on GitHub.

Chapters checks every request from the hub itself, apart from Access:

- The tunnel reaches the server on a port of its own, the server's port plus one, so a request from it never
  passes for one from this machine.
- Each request needs a sign-in token signed with your Access team's keys, for the hub's application, naming your
  email.
- Every machine shares the hub's origin, so the hub and the server both turn away requests started by another
  site. A link from elsewhere may still open a page.
- The hub has no `workers.dev` or preview address, which would skip the sign-in.

## How it works

- **Server** (`src/server`): a local Node process on `127.0.0.1:4517` and `[::1]:4517`, linked to as
  `chapters.localhost:4517`. It runs git against the repository's git directory, keeps reviewed marks, guides and
  settings in SQLite through Prisma, and watches the repository's refs.
- **Page** (`src/web`): a React app that talks to the server over tRPC. It holds one event stream open, over a
  WebSocket; when the server says something changed, the page refetches that part. A stream held as a request
  would take one of the six connections a browser gives an address, for all of its tabs together.
- **Shared** (`src/shared`): the types and the review-state rules both sides use.

Three decisions shape the rest:

- **Reviewed marks follow the diff, not the commit.** A mark is stored against a hash of the lines a file's diff
  adds and removes.
- **The diff you are reading does not move.** The rail always shows the review as it is now. If the open commit
  is rewritten, the page keeps the version you opened and offers an Update button.
- **The page keeps almost nothing itself.** The selected commit, the current file, the folds and the settings
  are saved on the server, so a reload or another tab comes back to the same place.

Any website open in your browser, and any program on your machine, can reach a server on localhost, so the server
only answers its own page and the `chapters` command. The page is known by its origin, which a browser states on
every request and a website cannot fake, and by a cookie that the link from `chapters open` gives the browser. The
`chapters` command is known by an access token, created on first start and kept where only you can read it. It
sends the token only to a server that shows it holds the token too, so a program that takes the port while Chapters
is down is sent nothing.

## Where things are kept

`~/.local/share/chapters/` (or `$XDG_DATA_HOME/chapters`, or `$CHAPTERS_DATA_DIR`) holds the database, the access
token, the Linear key, the editor checkouts, the server log, the tunnel's settings and token
(`tunnel.json`, `tunnel-token`), and under `asks/` the files of commits a question was asked about and the web pages
each note's answers may open, each removed a day after it was last used, along with the sessions Claude Code kept
of the questions under `~/.claude/projects/`. Under `screens/` are each repository's screens recipe and the
screenshots and log of each screens run. `CHAPTERS_PORT` changes the port.

In a repository, Chapters only adds refs of its own: `refs/chapters/pull/<number>` for a pull request's head, and
`refs/chapters/reviewed/<sha>` to keep a commit you reviewed a file in, so what changed since can still be shown
after the branch is rewritten.

## Put off

[docs/later.md](docs/later.md) keeps what was talked through and left for later, with what would bring each back.

## Develop

```sh
npm run dev         # server with restart on change, and the page with hot reload on http://127.0.0.1:5173
npm run typecheck
npm test            # the rules a review depends on: diff keys, review states, rewritten commits, guides
npm run format
npm run db:migrate  # after changing prisma/schema.prisma
```

To open a review on the page `npm run dev` serves, take a link that `chapters open` prints and change its start to
`http://127.0.0.1:5173`.
