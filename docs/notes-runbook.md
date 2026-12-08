# Notes: things to test

Every notes behaviour, in an order that can be done in one sitting on any pull request's review. Notes are private,
so nothing leaves Chapters until the copy step. Part 4 has only run against a stand-in for Claude: a real answer
and a real lookup are still to be seen.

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

1. **Edit:** change the words and save. The card updates in place.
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
4. **The answer:** in its own box headed by the Claude spark and the model, under the question's box headed "You";
   at its foot, the time, the cost, and how many files and lookups it read.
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

1. **Defaults:** notes not sent yet are ticked. Questions are marked orange, say how many answers they have, and
   are unticked.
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
