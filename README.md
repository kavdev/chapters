# Chapters

Commit-by-commit code review that runs on your own machine.

A review is the commits between a base and a head, and each commit is a chapter. Chapters reads git directly, so
it works on a local branch with no pull request, and it updates as the branch changes.

## Requirements

- Node 24.11 or newer
- git

## Set up

```sh
npm install
npx prisma generate
npm start  # runs the server in the terminal
```

## How it works

- **Server** (`src/server`): a local Node process on `127.0.0.1:4517` and `[::1]:4517`, linked to as
  `chapters.localhost:4517`. It runs git against the repository's git directory, keeps reviewed marks and settings
  in SQLite through Prisma, and watches the repository's refs.
- **Shared** (`src/shared`): the types and the review-state rules both sides use.

One decision shapes the rest:

- **Reviewed marks follow the diff, not the commit.** A mark is stored against a hash of the lines a file's diff
  adds and removes.

Any website open in your browser, and any program on your machine, can reach a server on localhost, so the server
only answers its own page. The page is known by its origin, which a browser states on every request and a website
cannot fake, and by a cookie that a sign-in link gives the browser.

## Where things are kept

`~/.local/share/chapters/` (or `$XDG_DATA_HOME/chapters`, or `$CHAPTERS_DATA_DIR`) holds the database and the access
token. `CHAPTERS_PORT` changes the port.

## Develop

```sh
npm run typecheck
npm test            # the rules a review depends on: diff keys, review states
npm run format
npm run db:migrate  # after changing prisma/schema.prisma
```
