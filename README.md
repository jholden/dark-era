# Dark Era

A Napoleonic real-time tactics game for Mac and Windows. Pick an army, then attack or defend the hill against the computer or a friend.

## Run from source

Needs Node 22 or newer.

    npm install
    npm start

To play a friend on the same network, one player sends the invite shown in the lobby and the other pastes it into theirs. The host's firewall must allow Dark Era. Ctrl+N (Cmd+N on a Mac) starts over.

## Build the installers

On GitHub, open Actions, choose "Build desktop apps" and press "Run workflow". The Mac and Windows installers appear on the finished run. `npm run package` builds one for the computer you are on, into `release/`.

The apps are not signed with a paid developer certificate, so Mac and Windows warn the first time you open them.

## Develop

    npm test
    npm run typecheck
    npm run serve     # game server only, without the desktop window

- `src/sim.ts`: battle rules and unit stats. Start here to change balance.
- `src/ai.ts`: the computer commander.
- `src/protocol.ts`: messages between game and server, and the nations.
- `server/`: matches, and the authoritative battle loop.
- `src/main.ts`: lobby and controls.
- `src/field.ts`, `src/regiment.ts`: 3D drawing.
- `electron/main.ts`: the desktop window, which runs the server inside the app.
