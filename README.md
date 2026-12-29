# Dark Era

A Napoleonic real-time tactics game in the browser, against a friend or the computer. Pick an army, then attack or defend the hill.

## Run

Needs Node 22 or newer.

    npm install
    npm start

Open http://localhost:3000. Choose "Play against the computer", or send the link in the lobby to a friend. The server only runs on your computer, so an opponent elsewhere needs you to host it somewhere they can reach. Set `PORT` to change the port.

    npm test
    npm run typecheck

## Layout

- `src/sim.ts`: battle rules and unit stats. Start here to change balance.
- `src/ai.ts`: the computer commander.
- `src/protocol.ts`: messages between browser and server, and the nations.
- `server/`: matches, and the authoritative battle loop.
- `src/main.ts`: lobby and controls.
- `src/field.ts`, `src/regiment.ts`: 3D drawing.
