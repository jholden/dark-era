# Dark Era

A Napoleonic real-time tactics game for Linux, Mac and Windows. You are a general on the field with your army. Lead France, Britain, Prussia, Russia or Austria. Fill eight slots with infantry, riflemen, mercenaries, cavalry, artillery, sappers or a band, choose one more legion as reinforcements, then kill the enemy general before he kills you, against the computer or a friend. Up to four can play, 2 against 1 or 2 against 2, with four slots for each general of a pair. If one of a pair falls, his teammate takes over his army.

## Run from source

Needs Node 22 or newer.

    npm install
    npm start

Type your name at the top of the lobby. The game remembers it, and you can change it there any time before a battle.

To play with a friend anywhere, one player creates a party in the lobby and the other types in its four letters. Both need the same version. Either can leave it again in the lobby. The public PeerJS service introduces the two computers. Without internet, one player on the same network sends the invite link instead, and his firewall must allow Dark Era. Ctrl+N (Cmd+N on a Mac) starts over.

## Controls

| Action | Control |
|---|---|
| Select a soldier, or several | Click, or drag a box |
| Select a whole legion | Click its flag bearer, or his flag |
| Add to the selection | Shift |
| Save or recall a group | Ctrl+1 to 9, then 1 to 9 |
| Move or attack, man a wall, enter a house | Right-click |
| Move the camera | W, A, S, D, the arrow keys, or the screen edges |
| Turn the camera | Q, E |
| Ready, aim, fire, reload | R, T, F, G |
| Fire at will on or off | V |
| Charge with bayonets, swords or lances | B |
| Line, column, square, skirmish | L, C, Z, K |
| Call in your reinforcements, once | H |
| Find yourself | Space |
| Sappers: build an earth wall, stakes or a bridge | Build (O), pick one, click where it goes. R turns a wall, or drag |
| Sappers: bridge a river, break a wall, chop a tree | Right-click it |
| Stop | X |
| Sound on or off | M |

## Ground

- **Hills:** men on high ground see farther, shoot and strike better, and are harder to hit from below. Marching uphill is slow.
- **Woods:** men among the trees are harder to hit and harder to spot, but horses and guns move slowly. Trees stop many cannonballs, so a cannon needs a clear view. Mortars fire over them.

- **Rivers:** too deep to cross except by a bridge. Select sappers, press Build and pick Bridge.
- **Marshes:** slow for everyone, above all horses and guns.
- **Farms:** nobody can walk through a house, a barn or a stone wall, so the way in is by the four gates. Buildings stop bullets, and men close behind a wall are much harder to hit.
- **Fences:** only horses can cross them. Everyone on foot, and every cannon, has to use the gate or go around.
- **Houses:** nobody can enter the three-floor houses of the city. Into the others, men go by the front door one after another, and shoot from the windows on their own, one man at each. A few cannonballs drive them out, and sappers break in quickly.
- **Sappers:** each legion has timber to build four times, earth walls or bridges. Every tree they chop gives them timber for one more, up to four.
- **Stakes:** nobody gets through them, on foot or on horseback, but they don't stop bullets. Cannonballs smash them, and sappers can take them down.
- **Cavalry:** horsemen charge in a curve and come in from the side, unless they start close or something is in the way.
- **Replay:** when a battle is over, watch it again from any side, with both armies in sight.
- **Letters:** generals offer a draw or surrender by letter. Click a folded one to break its seal. An offer waits until it is answered, and a yes ends the battle with no winner.
- **Computer generals:** their sappers bridge rivers, plant stakes in front of their cannons and chop trees for timber. Their gunners look for a clear shot.
- **Canister:** cannon fire a spread of small shot at anyone who comes close.

## Morale

A legion loses heart as its men fall and runs when it has none left. Killing enemies and hearing a band raise it. The bar at the top shows the whole army; legions that are destroyed or running count as nothing.

Losing a flag bearer costs his legion a lot of morale, and every other legion a little.

## Release a new version

On GitHub, open Actions, choose "Release" and press "Run workflow". When it is done, the installers for Linux, Mac and Windows are on the Releases page. Installed copies fetch the new version by themselves, and the menu then has a button to restart and update. If a Mac doesn't let the game replace itself, that button opens the installer. This only works while the repository is public.

`npm run package` builds one for the computer you are on, into `release/`.

The apps are not signed with a paid developer certificate, so Mac and Windows warn the first time you open them.

## Develop

    npm test
    npm run typecheck
    npm run serve     # game server only, without the desktop window

- `src/sim.ts`: battle rules and unit stats. Start here to change balance.
- `src/battlefields.ts`: what each battlefield is made of, and the maker of random ones.
- `src/map.ts`, `src/formation.ts`: the ground, how far men see, and where they stand in formation.
- `src/ai.ts`: the computer commander.
- `src/protocol.ts`: messages between game and server, and the nations.
- `server/`: matches, the authoritative battle loop, and what each player is allowed to see.
- `src/main.ts`: title screen, settings, lobby, selection and orders.
- `src/title.ts`: the five battles behind the menus. `public/title` holds a picture of each one's first moment, shown while it loads.
- `src/icons.ts`: the drawings on the order buttons.
- `src/portraits.ts`: the pictures in the army slots.
- `src/field.ts`: camera, light and automatic quality.
- `src/figures.ts`, `src/shapes.ts`, `src/army.ts`: sculpting and animating the men, horses and guns.
- `src/horse.ts`: the horse's body and its walk, trot and gallop.
- `src/flags.ts`, `src/landscape.ts`, `src/fog.ts`, `src/smoke.ts`: flags and wind, forest, fog of war, powder smoke.
- `src/sound.ts`, `src/music.ts`: sounds and the title music.
- `build/icon.png`, `public/icon.png`: the app icon.
- `electron/main.ts`: the desktop window, which runs the server inside the app.

## Recordings

Everything in `public/audio` comes from public domain (CC0) sources:

- Sword clashes: "Weapons and Apparel SFX Library" and "Tinysized SFX Library" by Jan Schupke (vehiclemusic.eu).
- Victory cheer: "Male Grunt/Yelling Sounds" (OpenGameArt), layered into a crowd. The fanfare uses the same instrument recordings as the bands.
- Rain and thunder: from "Game Sound Effects" by ChrisWu132 (CC0, originally on OpenGameArt).
- Birdsong: cut from "Ambient Bird Sounds" by isaiah658 (CC0, OpenGameArt).
- Cries of the fallen and the yells of a charge: also "Male Grunt/Yelling Sounds".
- Gunshots: real black powder shots and shotgun and rifle reports from "The Free Firearm Sound Library" and "Gunshots", and the cannon of "Battle at Sea" (all OpenGameArt).
- Musket drill: layered from "RPG Audio" by Kenney, "100 CC0 metal and wood SFX" (OpenGameArt) and the Weapons and Apparel library above.
- Bands: played with recorded trumpets, horns, trombone and drums from VSCO 2 Community Edition by Versilian Studios.
- Marches: "The British Grenadiers" (traditional), "La Marseillaise" (Rouget de Lisle, 1792), "Heil dir im Siegerkranz" (Prussia's royal anthem from 1795), "Gott erhalte Franz den Kaiser" (Haydn, 1797) and "Slava" (Russian traditional, printed 1790).
- French, German and Russian orders are computer voices made with Piper: "Thorsten" (German), "Dmitri" and "Denis" (Russian) are CC0. French uses "UPMC Pierre" (CC BY-SA 4.0).
- English orders: "Fire!" uses the Piper voices "Joe" (CC0), "Bryce" and "John" (public domain); "March!" is from "Orc Voice" (OpenGameArt).
- Title music: the Allegretto of Beethoven's Seventh Symphony, 1812. Played from the Mutopia Project's public domain score with the recorded instruments of GeneralUser GS by S. Christian Collins, whose license allows any use in music.
