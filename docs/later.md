# Later

Things that were talked through and put off on purpose. Each says what it is, why it waits, and what would bring
it back.

## Sending notes to GitHub as a review

**What:** turn the notes written in Chapters into a GitHub review of the pull request: each note on lines becomes
a comment on those lines, a note on a file or a commit goes into the review's body, and the whole is posted as
one review, with a verdict.

Posting a single comment on GitHub from a chapter was built since (hold Alt, or `Alt+M`), and so was answering
and resolving GitHub's threads. What is left here is the review itself: several comments sent as one, and
approving or asking for changes with them.

**Why it waits:** notes go to an agent today, by copying them, and that is the use they were
built for. Posting to GitHub is a second audience with its own rules, and nothing has needed it yet. Put off on
2026-11-25, when seeing, answering and resolving GitHub's own threads in the diff was taken up instead.

**What would bring it back:** finding yourself retyping notes into GitHub's review box, or tiring of every
comment notifying on its own, which a review would send as one.

**What was already worked out:**

- A note is on a commit's diff, and GitHub takes a comment on a line of one commit only where the pull
  request's diff up to that commit shows the line. A note anywhere else would have to go into the review's body
  with its code quoted. The rule is already in the code, for single comments.
- GitHub allows one review in progress for each person on a pull request. While one is open it hides a reply
  inside it and refuses a single comment, which is why Chapters posts nothing then. A review built here would be
  that one review.
- A question to Claude would not be sent, or only on request: it is usually answered where it stands.
- It writes to GitHub as you, so it would post a pending review that is finished on GitHub, or ask before it
  submits one.
- A note records when it was last copied. It would have to record that it went to GitHub, too.

## Drawing only the lines of a diff that are on screen

**What:** have the diff library draw only the lines near the window, with the virtualizer it ships
(`Virtualizer` in `@pierre/diffs`), instead of every line of every file of a commit.

**Why it waits:** a commit of many files was made fast another way, on 2026-11-25: a diff that is off screen is
skipped by the browser (`content-visibility` on a file's body), which keeps every line in the page. With the
virtualizer the browser's own find (Ctrl+F) only finds the lines that are drawn, and that was not worth giving
up.

**What would bring it back:** reading single diffs of thousands of lines often. Moving a picked line through a
6,000-line diff takes about 160 ms a key press today, and took 19 ms with the virtualizer. Or a commit so large
that building its page is itself too slow: skipping a diff saves its layout and painting, not its making.

**What was already worked out:**

- It was tried on a commit of 150 files. The page held 12,920 elements in place of 151,604, the heights it
  works out from each diff's line counts held still, a file far down was jumped to exactly, and picking lines
  with the keyboard worked.
- A note box scrolled out of sight kept its words and lost the keyboard.
- Not tried: going to a note or a GitHub thread deep inside a long file, which the page finds by looking for its
  card in the page, and the "wrap lines" setting, under which lines are of different heights.
- It is about fifteen lines in `ChangePane`: one virtualizer set up on the pane's scroller, handed to the diffs
  through `VirtualizerContext`.

## A lighter read of a Linear project

**What:** ask Linear for fewer attachments with each ticket of a project:
`attachments(first: 10, filter: { sourceType: { eq: "github" } })` in place of all of them.

**Why it waits:** nothing is refused today. It could not be tried against Linear when it came up, on
2026-11-25, and a filter Linear does not take would break the project view.

**What would bring it back:** adding to what the project view reads. Linear counts a query's cost from its
shape and refuses one above 10,000 points. The project's query works out to about 7,190, of which the
attachments, counted as fifty for each ticket, are nine tenths. With the limit and the filter it works out to
about 1,990. Linear's answer says what a query cost, in its `X-Complexity` header.

## Review state shared between machines

**What:** keep a review's notes on the hub instead of in each machine's own database, so a review started on one
machine can be picked up on another. With that, a note could also be resolved rather than deleted, and kept as a
record of what was decided.

**Why it waits:** most reviews stop mattering once their branch lands on development, and so do their notes.
A decision worth keeping belongs on the Linear ticket, as a comment if not in the description, where agents
already look; a store of resolved notes would be one more place an agent has to be given a way to read. Put off
on 2026-11-27, when going through the notes one by one was taken up with deleting as the only way to be done
with one.

**What would bring it back:** reviewing one branch from two machines, or missing a deleted note's conversation.

**What was already worked out:**

- A resolved note would live only in the Notes dialog, in a tab or a folded "Resolved" section, and never in the
  diff: being done with a note is about clearing its conversation out of the way.
- Each machine keeps its own SQLite database, `chapters.db` in its data directory. The hub is a Worker that lists
  the machines and passes requests through their tunnels, and keeps nothing of its own.

## Putting a note's conversation on its Linear ticket

**What:** from a note, post a comment to the ticket its commit names: Claude reads the note and the replies under
it and writes the background, what was decided and how it was resolved, and the note is deleted once the comment
is posted.

**Why it waits:** the agent that answers the notes usually updates the ticket itself, so the decisions reach
Linear without it. Put off on 2026-11-27, when going through the notes one by one was taken up.

**What would bring it back:** deleting notes whose decisions never made it to the ticket.

**What was already worked out:**

- Decisions belong on the ticket, as a comment if not in the description, because that is where agents already
  look. This is also why notes are deleted when done with rather than kept as resolved (see "Review state shared
  between machines").
- Chapters holds a Linear key and moves tickets from state to state (`src/server/linear/tickets.ts`), but
  writes no comments yet.
- A commit can name several tickets ("ENG-4089 ENG-4159 ENG-4190 ENG-4225"), so the action has to ask which one,
  or offer each.

## Notifications when an answer or a guide is ready

**What:** a notification when something Chapters was waiting on is done: an agent replied under a note, Claude
answered a question, or a guide was written. On the phone it comes through the app the hub installs, and on the
desktop through the browser, so a review doesn't have to stay open, or be reopened, to see whether it happened.
A tap opens the review on the note, or on the chapter.

**Why it waits:** the first round of the app was installing it on the phone's home screen, so a review opens full
screen from an icon. Notifications need a service worker in the page, a subscription for each browser, and every
machine able to send them. Put off on 2026-11-28, when the install was taken up.

**What would bring it back:** reopening a review to see whether an answer or a guide came in, or missing a reply
for hours because nothing said it was there.

**What was already worked out:**

- Each machine sends its own notifications with Web Push, outward through the browser's push service (Google's,
  for Chrome). The machine only makes outgoing requests, as cloudflared does, so nothing is opened up.
- A browser holds one push subscription for each site and key, and every machine is on the hub's one site. So
  every machine has to sign with the same VAPID key pair, which `chapters tunnel` would give each machine it links.
  A machine keeps the subscriptions of the browsers that turned notifications on, and sends to each.
- A page at `chapters.localhost` is a site of its own, and a secure one, so the desktop's browser can subscribe
  there too, with the machine's own key.
- The page asks for permission from a switch, never by itself on load. Chrome has begun taking the permission
  back from sites that send much and get little attention; installed apps are said to be spared.
- Links that open a review on a note already exist (`#review=…&note=…`, as `chapters note reply` prints them).

## A difference view of a screen

**What:** a fourth way to compare a screen's two screenshots, beside Two-up, Swipe and Onion: one image with the
pixels that differ marked, so a moved border or a changed gray is found without looking for it.

**Why it waits:** Swipe and Onion already show a small change, when the line is dragged across it or one screenshot
is faded into the other, and a difference view is only as good as the two screenshots are alike. A cursor that blinks or a date that moves on would light up
on every screen until recipes hide such things well. Put off on 2026-12-02, when screens were built.

**What would bring it back:** missing a real change that both views showed, or screens marked as changed whose
difference nobody can find.

**What was already worked out:**

- A screen counts as unchanged only when its two screenshots are the same byte for byte. A difference view needs
  the pixels read, which nothing does today: the server only reads a PNG's size from its header.
- It works only where Swipe and Onion do, on two screenshots of one size. A side that stopped before its last step
  shows another state of the page, and marking every pixel of it says nothing.
- A count of differing pixels would also let "No visible change" allow for a pixel or two of noise.

## Removing the screenshots of old runs

**What:** remove a run's screenshots and log some weeks after they were last looked at, as the files of a question
to Claude are removed a day after their last use.

**Why it waits:** they are small. A run of the test app kept between 100 and 300 KB, and a commit keeps one run:
its earlier one is removed when new screens replace it, and a failed attempt's when the commit is tried again.
Put off on 2026-12-02.

**What would bring it back:** `screens/runs` in the data directory growing to a size worth noticing, most likely
from full-page screenshots at a device scale of 2, or from many runs of `chapters screens check`.

**What was already worked out:**

- A commit's row names the run whose screenshots it shows. Removing that run's directory by age has to remove
  the row's screens with it, or the band shows screenshots that no longer load.
- The directory of a `chapters screens check` belongs to no row, so it can go by age alone.
- A screenshot's address never changes and is cached for good by the browser, so a removed one can still show
  on a machine that loaded it before.

## A screens recipe kept in the repository

**What:** read a recipe from the repository itself, such as `.chapters/screens/recipe.json`, so that a team
shares one, with the recipe in the data directory used first when both are there.

**Why it waits:** a recipe is commands that run on your machine, and one kept on your machine can't be changed
by a pull request you are only reading. `/chapters recipe` writes one in a few minutes for each person, with the
paths and the database of their own setup. Decided on 2026-12-02.

**What would bring it back:** several people keeping the same recipe for one repository by hand, and fixing the
same breakage in each copy.

**What was already worked out:**

- The recipe would have to be read from the repository's main checkout, never from the commit a run checks out:
  otherwise the commit under review chooses the commands that run.
- A shared recipe has to work on every machine, so what differs between them (a database's name, where the
  packages are) would move into variables or into a small file of each person's own.

## Taking several chapters' screens at once

**What:** let runs of different chapters go at the same time, each in its own worktree, or start the app without
the commit in a second worktree while Claude is still exploring the app with it.

**Why it waits:** one run at a time keeps a recipe simple: it needs no thought about two runs sharing a
database or a fixed port, and only one copy of the app is up. It also leaves room to reuse a chapter's screenshots
on the commit as the next chapter's before side, when the next chapter's screens are the same pages, which only
works while runs go in order. Decided on 2026-12-02.

**What would bring it back:** waiting on screens for a long pull request often enough to mind it, or an app slow
enough to start that starting it twice is most of a run.

**What was already worked out:**

- Parallel runs would be the recipe's choice, such as `"parallel": 2`, since only the recipe knows whether its
  runs can share what a worktree doesn't separate. The `/chapters recipe` skill would ask.
- Within one run, the side before the commit can't be taken until Claude has chosen the screens on the commit's
  side, but its app could be starting meanwhile. That saves one start of the app a run, at the cost of two copies
  of the app running for a while.
