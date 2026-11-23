# Chapters

Commit-by-commit code review that runs on your own machine.

A review is the commits between a base and a head, and each commit is a chapter. Chapters lists them in a rail
that is always visible, shows each commit's full message above its diff, and lets you mark files as reviewed
inside each chapter. It reads git directly, so it works on a local branch with no pull request, and it updates as
the branch changes.

## Requirements

- Node 24.11 or newer
- git

## Set up

```sh
npm install
npm run build
npm start  # runs the server in the terminal
```

## How it works

- **Server** (`src/server`): a local Node process on `127.0.0.1:4517` and `[::1]:4517`, linked to as
  `chapters.localhost:4517`. It runs git against the repository's git directory, keeps reviewed marks and settings
  in SQLite through Prisma, and watches the repository's refs.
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
only answers its own page. The page is known by its origin, which a browser states on every request and a website
cannot fake, and by a cookie that a sign-in link gives the browser.

## Where things are kept

`~/.local/share/chapters/` (or `$XDG_DATA_HOME/chapters`, or `$CHAPTERS_DATA_DIR`) holds the database and the access
token. `CHAPTERS_PORT` changes the port.

## Develop

```sh
npm run dev         # server with restart on change, and the page with hot reload on http://127.0.0.1:5173
npm run typecheck
npm test            # the rules a review depends on: diff keys, review states
npm run format
npm run db:migrate  # after changing prisma/schema.prisma
```
