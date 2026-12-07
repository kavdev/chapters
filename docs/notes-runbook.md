# Notes: things to test

Every notes behaviour, in an order that can be done in one sitting on any pull request's review. Notes are private,
so nothing leaves Chapters until the copy step. Part 4 has only run against a stand-in for Claude: a real answer
and a real lookup are still to be seen.

Parts 1 to 3 are about the notes themselves. Do them with the "Claude replies" switch off (it is under a note's
box once you type), so that no reply is started and nothing is spent. Part 9 turns it on.

## 1. Writing notes

1. **Line note:** point at a line number and press the +. The + sits in front of the number. A box opens with
   "Write a note on line N…" and nothing else. Type: Cancel and Save come in. Ctrl+Enter saves, and the note
   appears under the line as "Note · line N · not sent".
2. **Range:** drag across several line numbers. The lines light up while you drag, with a count beside the
   pointer. The box says "lines N–M".
3. **Changing a range:** with the box open, drag the first or the last line number of the range (each has a
   grip) to move that end. Shift+click a line number to move the end nearer to it.
4. **Removed line:** start a note on a red line. Its place ends with "before", as does one on any line of the left
   column.
5. **File note:** press `M` on a folded file, or the note button in a file's header. The file unfolds and the box
   sits above the diff.
6. **Commit note:** press `Shift+M`, or the note button in the toolbar, left of the search. The box sits under the
   commit message.
7. **Words are kept:** type something, then start a note on another line, in another file, or with `M`. The box
   moves and the words come along. Open another chapter and come back: the box is still open with its words.
8. **From the keyboard, with the pointer:** put the pointer on a line and press `X`. The line lights up. `M`
   opens a note box on it. Escape closes the box and the line stays lit; Escape again lets go of it. `X` on the
   picked line also lets go, and `X` on another line moves there.
9. **From the keyboard alone:** go to a file with `↓` and press `X` without touching the mouse. Its first line
   lights up. `↓` and `↑` move the line, and the page follows it. In the split layout `←` and `→` move it
   between the columns, where the row has a line on that side. Escape lets go, and `↓` moves over files again.
10. **Collapsing:** the mark at the start of a note, a question or a guide's warning collapses it to its first
    line. Go to another chapter and back: it is still collapsed.
11. **Closing:** Escape, Cancel, or the ✕ of an empty box.
12. **Keys while typing:** letters like `j`, `r` and `t` type into the box and trigger nothing.

## 2. Editing and deleting

1. **Edit:** change the words and save. The card updates in place. Edit is there until something is said under
   the note.
2. **Delete:** the link turns into "Delete this note?" with Delete and Keep. Escape, Keep, or clicking elsewhere
   keeps the note; Delete removes it.

## 3. Counts

- The rail shows a note count on each chapter that has notes, and a "Notes (N)" button, which is a faint
  "Notes" while the review has none.
- The file header shows its note count.

## 4. Ask Claude (spends usage)

1. **From the keyboard:** `Ctrl+M` asks about the picked line, or about the current file when no line is picked.
   `Ctrl+Shift+M` asks about the commit.
2. **With the mouse:** hold Ctrl. The + and the header note buttons turn orange. Ctrl+click starts a question:
   the box has an orange edge and, once you type, the model that will answer and an orange Ask button.
   Ctrl+Enter asks; Enter is a new line.
3. **While it works:** the Claude spark turns, and the line beside it says what Claude is doing: "Reading
   core/mixins.py…", "Searching for …", "Looking up ENG-… in Linear…".
4. **The answer:** under it, the model, the time, the cost, and how many files and lookups it read.
5. **Later-chapter question:** on an early chapter, ask about something a later chapter changes. The answer should
   name that chapter by short SHA, and the SHA should be a link that opens it.
6. **Context:** ask something only a ticket's comments, the pull request's conversation, another pull request or
   the history can answer ("when was this function added?", "what does the ticket say about ordering?"). The
   activity line should show it reading the ticket or looking it up.
7. **Follow-up:** type in the box under the answer and press Ctrl+Enter. It should answer
   with the first question in mind.
8. **Model picker:** it opens on the model used last.
9. **Failure:** run `chapters restart` while an answer is being written. The card should say "No answer came. The
   server restarted before the answer came." with "Try again", and Try again should answer without duplicating
   the question.

## 5. The notes dialog (`T`)

1. **Defaults:** notes not sent yet are ticked, except one Claude is replying under and one with a choice still
   to make. Questions are marked orange, say how many answers they have, and are unticked.
2. **Order and reading:** the rows are in the order the notes sit in the review: by chapter, the commit's own
   first, then by file as the pane shows them, then by line. Each row is unfolded to its code, its words and
   everything replied under it. "Fold all" folds them to a line each, and they stay folded after closing and
   opening the dialog again.
3. **Jump:** click a row's file and line. The dialog closes, the chapter opens, the file unfolds, the note opens
   if it was folded, and it scrolls into view with a ring for a moment. The bar of part 8 opens on that note.
4. **Copy:** the button copies the ticked ones. Paste it somewhere and read it. It should carry the review title,
   how to reply, each chapter, and each note's file and lines with the code and its id in brackets.
5. **A chapter you name:** write "fold this into chapter N" on a chapter other than N, where N has no notes.
   The copied message should list chapter N with its SHA and subject.
6. **After copying:** the notes fold to "✓ Copied · date", can be unfolded or deleted, and show as "copied" in
   the dialog, where they can be ticked to copy again.
7. **Delete ticked:** tick some, press "Delete N ticked…", and answer the question. Only those are gone.
   "Tick all" then "Delete" clears a review when you are done with it.

## 6. Replies from an agent

1. **End to end:** copy a note to the agent that works on the branch. It should answer with
   `chapters note reply <id>` and give you the link it prints.
2. **The link:** it opens the review on that note, in its chapter.
3. **The reply:** it shows under the note as "Agent", in Markdown. A copied note that was folded opens again.
   The dialog marks the note "agent replied".
4. **Your answer:** type in the "Reply…" box and save. It shows as "You · not sent", and the note counts as
   waiting again. Copy it: the message should carry the note, the agent's reply quoted, and your reply.

## 7. Notes following commits

1. **Reword:** after a rebase that only rewords, the notes are still on the commit.
2. **Lines changed:** after an amend that changes the noted lines, the note says "Its lines are not among the
   ones this diff shows" and shows the old code.
3. **Other reviews:** a note shows in any other review of the same repository that contains the commit.
4. **Two tabs:** a note written in one tab appears in another tab of the same review without a reload.

## 8. Going through the notes

1. **Start:** press `Shift+T`, or "Go through N" in the dialog. The first note of the review comes into view with
   a bar along the foot of the diff: "Notes · 1 of N", the note's state ("agent replied", "not sent", "copied",
   "Ask"), and its chapter and file.
2. **Stepping:** `.` and `,` go to the next and previous note, across chapters. The arrows in the bar do the same,
   and are off at the first and the last note. With the bar closed, `.` and `,` do nothing.
3. **Back to it:** scroll away, then click the bar's chapter and file: the note comes back into view. `Shift+T`
   while the bar is open does the same, and does not go back to the first note.
4. **Deleting:** press Delete in the bar and answer the question. The note after it comes into view and takes its
   number ("3 of 4" becomes "3 of 3"); on the last note, the one before it does. Deleting the note in view from
   its own card does the same. Deleting the only note closes the bar.
5. **Stopping:** `Esc` closes the bar, once no box is open and no line is picked. So does ✕.
6. **From the overview:** `Shift+T` in the pull request overview leaves it for the first note.

## 9. Claude's replies and open threads (spends usage)

1. **The switch:** start a note and type. Left of Cancel are the switch "Claude replies" and, while it is on,
   the model that will reply. Switch it off, save, and start another note: it is still off. Switch it on again.
2. **A reply:** save a note with the switch on. The note shows at once, with the tag "Claude is replying" in its
   heading and a line under its words that says what Claude is doing. The box under it can't be typed in
   meanwhile. The reply then takes the line's place, with the model, the time, the cost and what was read.
3. **A clear note:** write something with one sensible way to do it ("rename this to `end_date`"). The reply
   confirms it in a line or two and puts no options. The heading goes back to "not sent".
4. **A choice:** write something with more than one way forward ("this check is duplicated in the view"). The
   reply ends in a question with two to four options, the first marked "Recommended", and the heading says
   "waits on you".
5. **Picking:** press an option. It gets a check, the others step back, and "Your decision · not sent" with
   "Change" shows under them. "Change" takes it back and all the options can be pressed again.
6. **In your own words:** under a choice, type in the box ("Or answer in your own words…") and press
   Ctrl+Enter. Your words show as "You · not sent", and Claude replies again with them in mind. The earlier
   options step back and can no longer be pressed.
7. **Short replies:** a reply is bullets where it lists things, and has no paragraph longer than three sentences.
   The same holds for an answer to a question (part 4). Code it sets off (ask for "a short preview of the code")
   is in the diff's colors. A long line of it wraps with "Wrap lines" on and the note stays as wide as its column;
   with it off, the line scrolls inside its block.
8. **A note without a reply:** one saved with the switch off, or written before, has "Ask Claude to reply" in its
   heading. It starts a reply with the model used last.
9. **Failure:** run `chapters restart` while a reply is being written. The reply says "No reply came. The server
   restarted before the reply came." with "Try again", which asks again and replaces the failed one.
10. **The pill:** with at least one note not sent, a pill sits at the lower right corner: "Threads" and what
    waits on you ("2 wait on you"), or "Claude is replying", or how many are decided. It is not there in a
    review without open notes.
11. **The list:** press the pill or `W`. The list has "Waits on you", "Claude is replying", "No reply came" and
    "Decided", each with its count, and only the groups that have notes. `W` or the arrow folds it. It is
    unfolded again after a reload if it was left so.
12. **From the list:** press a row: its chapter opens and the note comes into view with a ring. Press an option
    in a row under "Waits on you": the note moves to "Decided" with the option's name, and its card in the diff
    shows the same decision.
13. **With the bar:** press `Shift+T`. The pill, or the list, stands above the bar and covers none of it.
14. **The dialog:** press `T`. A note Claude is replying under is tagged "Claude is replying" and one with a
    choice to make "waits on you"; both are unticked. Its options can be pressed there too.
15. **The message:** decide a note with options and copy it. The message carries "Claude replied in the page:"
    with the question and the numbered options, then "My decision (option N):" with the option's words.
16. **On a phone:** the pill sits in the corner, and the list comes up as a sheet over the foot of the screen.
    A row closes the sheet and shows the note.
17. **Resolve:** under a note with a reply and no choice left to make, press "Resolve" in the heading, left of
    "Delete". The note folds to "✓ Resolved · not sent" with its replies counted and its words, and the list
    has it under "Decided" with "Resolved". It is still folded after a reload. Unfolded, the thread ends in
    "✓ Resolved" and the time. "Reopen" opens it again, and so does a reply in its box.
18. **What Resolve leaves alone:** a note with a choice that is not made has no "Resolve", and neither has one
    Claude is replying under or one nothing was said under. Under a sent note an agent replied to, "Resolve"
    folds the note as sent, and it no longer holds "Make the changes…" back.

## 10. Claude makes the changes (spends usage)

Use a branch you can throw away: Claude commits to a copy of it, and the last steps push.

1. **The button:** with a note that waits on you, or one Claude is replying under, "Make the changes…" at the
   foot of the open threads is dimmed, and says why when pointed at. With every note decided it can be pressed.
2. **The dialog:** it lists the decided notes, ticked, each with its chapter, its place and your decision. A
   note whose reply never came is listed unticked. "How a fix lands" has "Into its chapter" first and "New
   commits" second, and opens on the way used last, which is "Into its chapter" until a run was started. The
   model opens on the one used last. With nothing ticked the button is dimmed.
3. **Running:** start it. A bar across the top of the pane says "Claude is making the changes" with what it is
   doing right now, and the pill says the same. The bar is there in the pull request overview too.
4. **Stop:** press "Stop" while it runs. The bar says "The changes were not made. Stopped before the changes
   were finished." with "Try again…" and "Dismiss". The review shows the branch as it was.
5. **New commits:** let a run with "New commits" finish. The bar says "You are reading Claude's changes. They
   are not pushed." The new chapters are at the end of the list, each tagged "new". Each note Claude did is
   folded to a line that says "Done by Claude"; opened, it has Claude's reply with what it did and its commit.
   "What it did" unfolds Claude's account, with the model, the time and the cost.
6. **Into its chapter:** on another branch, run with "Into its chapter". The chapter keeps its subject and is
   tagged "changed", with a dot beside each file Claude changed. Such a file has "Changed by Claude" in its
   header, which opens only what Claude changed in it. A commit you had open says it was rewritten, with
   "Update".
7. **A note Claude leaves undone:** it replies under the note with why, and the note still waits, under
   "Decided".
8. **On top:** write another note, decide it and make the changes again. They go on top of the ones that are
   there, and the bar's account is of the last run.
9. **Discard:** press "Discard…", then "Discard". The review shows the branch as it was, Claude's replies about
   the changes are gone from the notes, and the notes wait to be acted on again.
10. **Push, pull request:** press "Push…". The dialog names the branch and lists the commits it gets and, after
    a rewrite, the ones it loses. Confirm: the bar says "Pushed." until GitHub shows the branch with the
    changes, then goes, and the chapters lose their tags.
11. **Push, branch moved:** push another commit to the branch from elsewhere, then press "Push…". The dialog
    says the branch has moved and offers no push. "Make the changes…" then refuses more changes on top, and
    says to discard these first.
12. **A local branch:** in a review of a local branch the button is "Move the branch…". Its dialog gives a
    command to copy. Run it: the bar goes, and the review shows the branch itself.
13. **No push by Claude:** in a note, ask for the branch to be pushed. Claude's reply says it could not, and
    the branch on GitHub has not moved. The same holds in a repository whose remote has a `pushurl` of its
    own.
14. **Restart:** run `chapters restart` while Claude is working. The bar says the server restarted, with "Try
    again…". Changes made by an earlier run are still there.
