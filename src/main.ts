import '@fontsource/cinzel/latin-500.css';
import '@fontsource/cinzel/latin-700.css';
import '@fontsource/eb-garamond/latin-400.css';
import '@fontsource/eb-garamond/latin-400-italic.css';
import '@fontsource/pinyon-script/latin-400.css';
import { DIFFICULTIES, type Difficulty } from './ai';
import type { Figure } from './army';
import { FORMATIONS, type Formation } from './formation';
import { Field, edgePan, type Graphics } from './field';
import { flagPicture } from './flags';
import { ICONS } from './icons';
import { MAPS, MAP_IDS, RANDOM_MAP, type MapId } from './battlefields';
import { FORECASTS, type Forecast } from './weather';
import { WALL_SHELTER, type Point } from './map';
import { nameForPainting, namesFor } from './names';
import { paintBattle } from './painting';
import { openGallery } from './gallery';
import { portraits } from './portraits';
import { MODES, NAME_LENGTH, NATIONS, cleanName, type BattleView, type ClientMessage, type Mode, type Muster, type Nation, type Recruit, type ServerMessage } from './protocol';
import {
  TEST_SLOTS, otherSide, dealFlags, hasEnoughFlags, hasFlagLeft, isBattery, RESERVE_SLOTS, SLOTS, SLOT_TYPES, isMounted, isMusketeer, isValidLoadout, middle, type Command, type Loadout, type Outcome, type Side, type SlotType, isRoomy, SHELL, STATS,
} from './sim';
import { chartPicture } from './chart';
import { Letter, type Writer } from './letter';
import { LegionCards, WarMap } from './panels';
import { Replay } from './replay';
import { joinParty, openParty, readCode, type Line } from './party';
import { readSaved, save } from './saved';
import { FIRST_MAP, TitleShow } from './title';
import { Tutorial } from './tutorial';
import { HousePlan } from './houseplan';
import { showUpdates } from './updates';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// Building the battlefield keeps the page busy for a few seconds, so let the menu and its picture appear first.
await $<HTMLImageElement>('backdrop').decode().catch(() => {});
await new Promise((painted) => requestAnimationFrame(() => setTimeout(painted)));

// --- Connection. The room name lives in the URL, so the page link is the invite.
const url = new URL(location.href);
const invited = url.searchParams.has('room');
const cameFromFailedJoin = url.searchParams.has('unreachable');
if (!invited) {
  url.searchParams.set('room', Math.random().toString(36).slice(2, 10).padEnd(4, '0'));
  history.replaceState(null, '', url);
}
const inviteLink = new URL(url);
inviteLink.searchParams.delete('unreachable');
$<HTMLInputElement>('link').value = inviteLink.href;
const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
const room = `${scheme}://${location.host}/ws?room=${encodeURIComponent(url.searchParams.get('room')!)}`;
let line: Line = openRoom(); // to the game's server: this computer's own, or in a friend's party his
/** Takes a seat at this computer's own game. */
function openRoom(): Line {
  const own = new WebSocket(room);
  own.onmessage = (event) => { if (line === own) receive(event.data); };
  own.onclose = () => { if (line === own) hangUp(); };
  return own;
}
const send = (message: ClientMessage) => line.send(JSON.stringify(message));

const field = new Field($<HTMLCanvasElement>('field'), FIRST_MAP);
const title = new TitleShow(field, $('field'), $<HTMLImageElement>('backdrop'));
$('slow').hidden = !field.withoutGraphicsCard;
const selected = new Set<number>();
const warMap = new WarMap($<HTMLCanvasElement>('war-map'), (p) => field.lookAt(p), (p) => {
  if (!battle || battle.winner || !selected.size) return;
  orderSelected({ kind: 'move', ...p });
  field.sound.order('march', ownNation());
});
const ofLegion = (regiment: number) => field.mine(side).filter((f) => f.recruit.regiment === regiment);
const legionCards = new LegionCards($('legions'), (regiment, add) => {
  if (!add) selected.clear();
  for (const f of ofLegion(regiment)) selected.add(f.recruit.id);
  showSelection();
}, (regiment) => {
  const men = ofLegion(regiment);
  if (men.length) field.lookAt(middle(men));
});
/** Dresses the interface in a nation's color. */
const wearColors = (nation: Nation) => document.documentElement.style.setProperty('--nation', NATIONS[nation].color);
let side: Side = 'west';
let battle: BattleView | null = null; // the latest news, or null outside battle
let seat = 0; // which of your side's generals you are
let armies: Muster[] = [];
let nations: Record<Side, Nation[]> = { west: ['france'], east: ['britain'] };
const ownNation = () => nations[side][seat];
const groups = new Map<string, number[]>(); // Ctrl+number selections
/** Your own men this battle, living and dead. */
let nameOf = namesFor(0);
const army = new Map<number, Recruit>(), kills = new Map<number, number>(), fallen: Recruit[] = [];
let leaving = false, lobbyWaits = false; // on your way out of a finished battle, and whether the lobby is open again already
let battleMap: MapId = 'forest', battleSeed = 0, battleNight = false;
let fatalError = false;
let justStarted = false;

function receive(text: string) {
  const message: ServerMessage = JSON.parse(text);
  if (message.type === 'lobby') {
    if (toldName !== line) tellName(); // a game you have just joined
    showLobby(message);
    $<HTMLButtonElement>('learn').disabled = message.seats.some(({ who }) => who === 'human'); // it is for one, so not while friends are here
    if (tutorial.isOn && leaving) leaveLesson();
    else if (battle && leaving) returnToLobby();
    else if (battle) lobbyWaits = true; // the other player has left the end screen, but you are still looking at yours
  } else if (message.type === 'start') {
    leaving = lobbyWaits = false;
    if (message.lesson) tutorial.begin(); else tutorial.end();
    battleMap = message.map;
    battleSeed = message.mapSeed;
    battleNight = message.night;
    side = message.side;
    seat = message.seat;
    armies = message.armies;
    const nationsOf = (of: Side) => armies.filter((a) => a.side === of).sort((a, b) => a.seat - b.seat).map((a) => a.nation);
    nations = { west: nationsOf('west'), east: nationsOf('east') };
    commanded = null;
    groups.clear();
    selected.clear();
    nameOf = namesFor(message.mapSeed);
    army.clear();
    kills.clear();
    fallen.length = 0;
    title.end();
    field.clear();
    field.setMap(message.map, message.mapSeed, message.night);
    letters = message.mapSeed;
    lastDraw = NO_DRAW;
    void loadBattle();
    $<HTMLImageElement>('flag').src = flagPicture(ownNation());
    justStarted = true;
    lastBeat = 0;
    storming = false;
    warMap.setGround(field.ground);
    legionCards.clear();
    wearColors(ownNation());
    $('role').textContent = NATIONS[ownNation()].name;
    goTo('battle');
  } else if (message.type === 'state') {
    battle = message.view;
    $('loading').hidden = true;
    field.show(battle, side, nations, seat);
    showTeam(battle);
    keepRoll(battle);
    const lost = field.flagsAmong(battle.deaths, side).filter((r) => field.obeys(r)), raised = field.flagsAmong(battle.flags.map(({ by }) => by), side).filter((r) => field.obeys(r));
    if (lost.length && !battle.winner) announce(lost.length > 1 ? `You have lost ${lost.length} flag bearers` : 'You have lost a flag bearer', 'bad', lost);
    else if (raised.length && !battle.winner) announce('Your flag is flying again', 'good', raised);
    const you = field.leader(side);
    if (justStarted && you) {
      field.lookAt(you, 26);
      justStarted = false;
    }
    const commandable = new Set(field.mine(side).map((f) => f.recruit.id));
    for (const id of selected) if (!commandable.has(id)) selected.delete(id);
    showCountdown(battle);
    showHud(battle);
    warMap.addMarks(battle.marks);
    legionCards.show(field.living().filter((f) => field.obeys(f.recruit)), selected, new Map(battle.legions.map(([id, morale]) => [id, morale])), (f) => portraits(f.nation)[f.recruit.type as SlotType], KINDS);
    showSelection();
    housePlan.show(field.ground, field.mine(side), selected);
    tutorial.watch(battle, { chosen: chosen(), mine: field.mine(side), enemies: field.living().filter((f) => f.recruit.side !== side), camera: field.viewpoint });
  } else if (message.type === 'replay') replay?.add(message.part, message.last);
  else {
    $('status').textContent = message.message;
    fatalError ||= message.fatal;
  }
}
function hangUp() {
  if (!fatalError) $('status').textContent = 'Connection lost. Press Ctrl+N (Cmd+N on a Mac) for a new game.';
  $<HTMLButtonElement>('ready').disabled = true;
  for (const [, button] of difficultyButtons) button.disabled = true;
  if (battle && !battle.winner) showResult('Connection lost', 'Press Ctrl+N (Cmd+N on a Mac) for a new game.');
  $('rematch').hidden = true;
}

// --- Screens
type Screen = 'menu' | 'settings' | 'lobby' | 'battle';
function goTo(screen: Screen) {
  housePlan.open(null);
  letter.clear();
  for (const id of ['menu', 'settings', 'lobby'] as const) $(id).hidden = id !== screen;
  $('hud').hidden = $('orders').hidden = $('general-orders').hidden = $('war-map').hidden = $('legions').hidden = screen !== 'battle';
  document.body.classList.toggle('learning', screen === 'battle' && tutorial.isOn);
  $('result').hidden = $('countdown').hidden = true;
  field.sound.playMusic(screen !== 'battle');
  if (screen === 'battle') $('gallery').hidden = true;
  if (screen === 'lobby') { showSlots(); field.prepare(nation); void drawMaps(); }
}
$('play').onclick = () => goTo('lobby');
const tutorial = new Tutorial($('tutorial'), () => { leaving = true; send({ type: 'leaveTutorial' }); });
$('learn').onclick = () => send({ type: 'tutorial' });
/** From the practice field back to the menu. */
function leaveLesson() {
  tutorial.end();
  document.body.classList.remove('learning');
  returnToLobby();
  goTo('menu');
}
$('back').onclick = () => goTo('menu');
$('open-settings').onclick = () => goTo('settings');
$('close-settings').onclick = () => goTo('menu');
$('quit').onclick = () => window.close();
showUpdates($<HTMLButtonElement>('update'));
$('quit').hidden = !navigator.userAgent.includes('Electron'); // a browser tab can't close itself

// --- Settings, kept between games
interface Settings { music: number; effects: number; graphics: Graphics; name: string; armies: Record<string, { loadout: Loadout; reserves: Loadout }> } // `armies` has the last one he led of each size
const settings: Settings = { music: 60, effects: 80, graphics: 'auto', name: '', armies: {} };
Object.assign(settings, readSaved());
if (typeof settings.armies !== 'object' || !settings.armies) settings.armies = {};
function applySettings() {
  field.sound.setLevels(settings.effects / 100, settings.music / 100);
  field.setGraphics(settings.graphics);
  save(settings);
}
for (const id of ['music', 'effects'] as const) {
  const slider = $<HTMLInputElement>(id);
  slider.value = String(settings[id]);
  slider.oninput = () => { settings[id] = Number(slider.value); applySettings(); };
}
$('effects').onchange = () => field.sound.beat();
const graphics = $<HTMLSelectElement>('graphics');
graphics.value = settings.graphics;
graphics.onchange = () => { settings.graphics = graphics.value as Graphics; applySettings(); };
const fullscreen = $<HTMLInputElement>('fullscreen');
fullscreen.onchange = () => { if (fullscreen.checked) void document.documentElement.requestFullscreen(); else void document.exitFullscreen(); };
document.addEventListener('fullscreenchange', () => { fullscreen.checked = document.fullscreenElement !== null; });

/** Your name, which the others see in the lobby and when a battle ends. */
let toldName: Line | null = null; // who has heard it
function tellName() { toldName = line; send({ type: 'chooseName', name: settings.name }); }
const nameBox = $<HTMLInputElement>('name');
let typing: ReturnType<typeof setTimeout> | undefined;
settings.name = cleanName(settings.name);
nameBox.maxLength = NAME_LENGTH;
nameBox.value = settings.name;
nameBox.oninput = () => {
  settings.name = cleanName(nameBox.value);
  save(settings);
  clearTimeout(typing);
  typing = setTimeout(tellName, 250); // once he pauses, not at every letter
};
nameBox.onblur = () => { nameBox.value = settings.name; };

// --- Lobby
const KINDS: Record<SlotType, { name: string; about: string }> = {
  infantry: { name: 'Infantry', about: '24 muskets with bayonets' },
  riflemen: { name: 'Riflemen', about: '16 rifles. Shoot far and straight, load slowly' },
  mercenaries: { name: 'Mercenaries', about: '12 foreign veterans. Quick to reload, hard to scare, and hard to spot in the woods' },
  sabers: { name: 'Sword cavalry', about: '12 riders. The best against other cavalry' },
  lancers: { name: 'Lancers', about: '12 spears. Best on the charge' },
  artillery: { name: 'Artillery', about: '2 cannon, 8 crew. Hit hard from far away' },
  mortars: { name: 'Mortars', about: '2 mortars, 8 crew. Press Aim to shell any place, even behind walls or in the woods. Slow and wild' },
  sappers: { name: 'Sappers', about: '8 men with axes, hammers and shovels. Dig earth walls, lay bridges and break down walls, but poor fighters. Can build 4 things, and chop trees for more timber' },
  band: { name: 'Band', about: 'Men nearby march and reload faster, and stay brave' },
};
const loadout: Loadout = ['infantry', 'infantry', 'riflemen', 'mercenaries', 'sabers', 'lancers', 'artillery', 'band'];
const reserves: Loadout = ['infantry'];
let nation: Nation = 'france';
let map: MapId = 'forest';
let ready = false;
let taken: Nation[] = []; // the nations of the other players

const choice = (parent: string, label: string, pick: () => void) => {
  const button = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
  button.onclick = pick;
  $(parent).append(button);
  return button;
};
const nationButtons = Object.entries(NATIONS).map(([id, { name }]) =>
  [id, choice('nations', name, () => send({ type: 'chooseNation', nation: id as Nation }))] as const);
for (const [id, button] of nationButtons) button.prepend(Object.assign(new Image(), { src: flagPicture(id as Nation), alt: '' }));
const mapInfo = (id: MapId) => (id === 'random' ? RANDOM_MAP : MAPS[id]);
const SCALES = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v17M7 20.5h10M4 5.5L20 9M4 5.5L1.5 12h5zM20 9l-2.5 6.5h5z"/></svg>'; // tipped to one side
const mapButtons = MAP_IDS.map((id) => [id, choice('maps', mapInfo(id).name, () => send({ type: 'chooseMap', map: id }))] as const);

/** Draws a little war map on each button, one at a time, so the page never freezes. */
let mapsDrawn = false;
async function drawMaps() {
  if (mapsDrawn) return;
  mapsDrawn = true;
  for (const [id, button] of mapButtons) {
    await new Promise((later) => setTimeout(later, 30));
    button.style.backgroundImage = `url(${chartPicture(id, 150)})`;
  }
}

const FORECAST_NAMES: Record<Forecast, string> = { surprise: 'Surprise me', clear: 'Clear', stormy: 'Stormy' };
for (const [id, button] of mapButtons) if (id !== 'random' && MAPS[id].uneven) button.append(Object.assign(document.createElement('span'), { className: 'unfair', title: 'Unfair on purpose', innerHTML: `${SCALES}Unfair` }));
const forecastButtons = FORECASTS.map((id) => [id, choice('weather', FORECAST_NAMES[id], () => send({ type: 'chooseWeather', forecast: id }))] as const);
const hourButtons = [false, true].map((night) => [night, choice('hours', night ? 'Night' : 'Day', () => send({ type: 'chooseNight', night }))] as const);
const sizeButtons = [false, true].map((big) => [big, choice('sizes', big ? 'Testing: large armies' : 'Normal', () => send({ type: 'chooseTesting', testing: big }))] as const);
const modeButtons = (Object.keys(MODES) as Mode[]).map((id) => [id, choice('modes', MODES[id], () => send({ type: 'chooseMode', mode: id }))] as const);
const roleButtons = (['attack', 'defend'] as const).map((role) => [role, choice('roles', { attack: 'Attack', defend: 'Defend' }[role], () => send({ type: 'chooseRole', role }))] as const);
const DIFFICULTY_NAMES: Record<Difficulty, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard', idle: 'Does nothing' };
const difficultyButtons = DIFFICULTIES.map((id) => [id, choice('computer', DIFFICULTY_NAMES[id], () => send({ type: 'addComputer', difficulty: id }))] as const);

/** Makes room for more legions, or sends away those that no longer fit. */
function resize(army: Loadout, slots: number) {
  while (army.length < slots) army.push(null);
  army.length = slots;
}
let armySize = 0;
/** Keeps the army for the next time he leads one of this size. */
function keepArmy() { settings.armies[armySize] = { loadout: [...loadout], reserves: [...reserves] }; }
/** Brings back the last army of this size, or makes the present one fit. */
function changeArmy(slots: number) {
  if (armySize) keepArmy();
  armySize = slots;
  const last = settings.armies?.[slots], known = (army: unknown): army is Loadout => Array.isArray(army) && army.length > 0 && army.every((slot) => slot === null || SLOT_TYPES.includes(slot));
  if (last && known(last.loadout) && known(last.reserves)) { loadout.splice(0, Infinity, ...last.loadout); reserves.splice(0, Infinity, ...last.reserves); }
  resize(loadout, slots);
}
const slotButtons = ([['slots', loadout, TEST_SLOTS], ['reserve-slots', reserves, RESERVE_SLOTS * 2]] as const).flatMap(([row, army, most]) =>
  Array.from({ length: most }, (_, i) => [army, i, choice(row, '', () => { army[i] = null; showSlots(); })] as const));
/** New legions join the army until it is full, then the reinforcements. */
const filling = () => (loadout.includes(null) ? loadout : reserves);
const kindButtons = SLOT_TYPES.map((type) => {
  const button = Object.assign(document.createElement('button'), { type: 'button', className: 'kind' });
  const text = document.createElement('span');
  text.append(KINDS[type].name, Object.assign(document.createElement('small'), { textContent: KINDS[type].about }));
  button.append(text, Object.assign(document.createElement('b'), { textContent: '+' }));
  button.onclick = () => { const army = filling(); army[army.indexOf(null)] = type; showSlots(); };
  $('palette').append(button);
  return [type, button] as const;
});

/** The first flag of the next battle, and which general of a pair you are. */
const flags = { first: 0, seat: 0 };
function showSlots() {
  const pictures = portraits(nation);
  const count = (army: Loadout, test: (slot: SlotType | null) => boolean) => army.filter(test).length;
  const army = filling(), banners = dealFlags([...loadout, ...reserves], flags.first, flags.seat);
  for (const [from, i, button] of slotButtons) {
    const slot = from[i];
    button.hidden = i >= from.length;
    button.className = slot ? '' : 'empty';
    button.textContent = slot ? KINDS[slot].name : 'Empty';
    button.style.backgroundImage = slot ? pictures[slot] : '';
    if (slot) button.prepend(Object.assign(new Image(), { src: flagPicture(nation, slot, banners[from === loadout ? i : loadout.length + i]), alt: '' }));
    button.title = slot ? 'Click to remove' : '';
    button.disabled = ready || !slot;
  }
  for (const [type, button] of kindButtons) {
    button.disabled = ready || !army.includes(null) || !hasFlagLeft([...loadout, ...reserves], type);
    button.title = hasFlagLeft([...loadout, ...reserves], type) ? '' : 'No flags left for more of these';
  }
  for (const [id, button] of nationButtons) { button.setAttribute('aria-pressed', String(id === nation)); button.disabled = ready || taken.includes(id as Nation); button.title = taken.includes(id as Nation) ? 'An enemy has this nation' : ''; }
  const used = count(army, (slot) => slot !== null);
  $('slot-hint').textContent = army === loadout ? `Army: ${used} of ${loadout.length} legions. Pick more below.` : used < reserves.length ? `Your army is full. Now pick ${reserves.length > 1 ? 'your reinforcements' : 'one legion as your reinforcements'}.` : 'Everything is full. Click a legion to remove it.';
  $<HTMLButtonElement>('ready').disabled = !ready && !(isValidLoadout(loadout, loadout.length) && hasEnoughFlags([...loadout, ...reserves]));
  $('ready').textContent = ready ? 'Not ready' : 'To battle';
}

/** The party he opened, or the one he joined. */
let party: { mine: boolean; close(): void } | null = null;
let partyNews = ''; // why he is on his own again
function showParty(host: boolean) {
  const mine = !!party?.mine, guest = party ? !mine : invited && !host;
  $('party-made').hidden = !mine;
  $('party').hidden = $('create-party').hidden = mine;
  $('leave-party').hidden = !mine && !guest;
  $('leave-party').textContent = mine ? 'Close the party' : 'Leave the party';
}
/** Ends the party he opened, which sends his friends home, or goes home himself from someone else's. */
function leaveParty(news: string) {
  if (!party) return history.back(); // he followed an invite, so his own game is the page before this one
  const { mine, close } = party;
  party = null;
  partyNews = news;
  if (!mine) line = openRoom(); // it sends him a new lobby
  close();
  showParty(true);
  $('status').textContent = news;
}
$('leave-party').onclick = () => leaveParty(party?.mine ? 'You closed the party.' : 'You left the party.');
$('create-party').onclick = async () => {
  partyNews = '';
  const button = $<HTMLButtonElement>('create-party');
  button.disabled = true;
  button.textContent = 'Creating…';
  try {
    const { code, close } = await openParty(room);
    $('party-code').textContent = code;
    party = { mine: true, close };
    showParty(true);
  } catch {
    $('status').textContent = "Couldn't create a party. Check your internet connection.";
  }
  button.disabled = false;
  button.textContent = 'Create a party';
};
$('party').onsubmit = async (event) => {
  event.preventDefault();
  const code = readCode($<HTMLInputElement>('code').value), button = $('party').querySelector('button')!;
  if (!code) { $('status').textContent = 'A party code has four letters, like KWRT.'; return; }
  button.disabled = true;
  partyNews = '';
  $('status').textContent = 'Looking for the party…';
  const early: string[] = []; // what the host says before the line is ready
  let host: Line | null = null;
  try {
    host = await joinParty(code, (text) => { if (!host) early.push(text); else if (line === host) receive(text); }, () => {
      if (line !== host) return; // he left
      if (battle) return hangUp();
      leaveParty(fatalError ? $('status').textContent! : 'Your friend closed the party.');
      fatalError = false;
    });
    const own = line;
    line = host;
    party = { mine: false, close: host.close };
    own.close();
    early.forEach(receive);
  } catch (error) {
    $('status').textContent = (error as Error).message;
  }
  button.disabled = false;
};
$('join').onsubmit = (event) => {
  event.preventDefault();
  const invite = new URL($<HTMLInputElement>('join-link').value);
  if (invite.protocol === 'http:' && invite.searchParams.has('room')) location.href = invite.href;
  else $('status').textContent = 'That is not a Dark Era invite.';
};
$('ready').onclick = () => {
  if (!ready) { keepArmy(); save(settings); }
  send(ready ? { type: 'unready' } : { type: 'ready', nation, loadout, reserves });
};
let painted: HTMLCanvasElement | null = null; // the best moment, kept while he watches the battle again
$('rematch').onclick = () => { const moment = painted ?? field.bestMoment; if (moment && $('result').classList.contains('won')) showGallery(moment); else backToLobby(); };

// --- The battle again
let replay: Replay | null = null;
const SPEEDS = [1, 2, 4, 8];
const speedButtons = SPEEDS.map((speed) => {
  const button = Object.assign(document.createElement('button'), { type: 'button', textContent: `${speed}×`, title: speed === 1 ? 'As fast as it was' : `${speed} times as fast` });
  button.onclick = () => { if (replay) replay.speed = speed; button.blur(); showReplay(); };
  return { speed, button };
});
$('replay-speeds').append(...speedButtons.map(({ button }) => button));
/** Puts the battlefield back as it was before the first shot. */
function setTheScene() {
  field.clear();
  field.setMap(battleMap, battleSeed, battleNight);
  field.spectating = true;
  opening = true;
}
let opening = false; // it begins with your general, as the battle did
$('watch').onclick = () => {
  painted ??= field.bestMoment;
  $('result').hidden = true;
  $('replay').hidden = $('war-map').hidden = false;
  if (replay) replay.restart(); else { replay = new Replay(); send({ type: 'replay' }); } // he may have watched it before
  setTheScene();
  showReplay();
};
function showReplay() {
  if (!replay) return;
  $('replay-play').textContent = replay.isOver ? 'Watch again' : replay.paused ? 'Play' : 'Pause';
  $<HTMLProgressElement>('replay-progress').value = replay.progress;
  const seconds = Math.floor(replay.seconds), clock = replay.isReady ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : 'Loading…';
  if ($('replay-clock').textContent !== clock) $('replay-clock').textContent = clock;
  for (const { speed, button } of speedButtons) button.setAttribute('aria-pressed', String(speed === replay.speed));
}
function playOrPause() {
  if (replay?.isOver) { replay.restart(); setTheScene(); } else if (replay) replay.paused = !replay.paused;
  showReplay();
}
$('replay-play').onclick = () => { playOrPause(); $('replay-play').blur(); };
/** Back to how the battle ended. */
function stopReplay() {
  $('replay').hidden = $('war-map').hidden = true;
  $('result').hidden = false;
  field.tempo = 0;
}
$('replay-done').onclick = stopReplay;
const isWatching = () => !$('replay').hidden;
/** Each player leaves the end of the battle in his own time. */
function backToLobby() {
  if (lobbyWaits) return returnToLobby();
  leaving = true;
  send({ type: 'rematch' });
}
function returnToLobby() {
  replay = painted = null;
  $('replay').hidden = true;
  leaving = lobbyWaits = false;
  battle = null;
  selected.clear();
  void title.begin();
  goTo('lobby');
}
let closeGallery = () => {};
/** The winner's reward: the best moment of the battle in oil, with visitors from our own time around it. */
function showGallery(moment: HTMLCanvasElement) {
  const painting = document.createElement('canvas'), names = (of: Side) => armies.filter((a) => a.side === of).map((a) => (a.name ? `${a.name} of ${NATIONS[a.nation].name}` : NATIONS[a.nation].name)).join(' and ');
  paintBattle(moment, painting);
  $('gallery').hidden = false;
  closeGallery = openGallery($<HTMLCanvasElement>('room'), painting, nameForPainting(), `${names(side)} victorious over ${names(otherSide(side))}${battleMap === 'random' ? '' : `, ${mapInfo(battleMap).name}`}, after ${$('clock').textContent}`);
}
$('leave').onclick = () => {
  closeGallery();
  $('gallery').hidden = true;
  backToLobby();
};

/** The places on both sides. You move by clicking another one or dragging your name onto it, and trade places with whoever is there. */
function showSeats(lobby: Extract<ServerMessage, { type: 'lobby' }>) {
  $('teams').replaceChildren(...[lobby.side, otherSide(lobby.side)].map((of) => {
    const team = document.createElement('div');
    team.append(Object.assign(document.createElement('small'), { textContent: of === lobby.side ? 'Your side' : 'The enemy' }));
    for (const { side: on, seat: at, who, name, nation: flag, ready: isReady } of lobby.seats) if (on === of) {
      const button = Object.assign(document.createElement('button'), { type: 'button', textContent: { you: name ? `${name} (you)` : 'You', human: name || 'Player', computer: 'Computer', empty: 'Empty' }[who] + (who === 'human' && isReady ? ', ready' : '') });
      if (flag && who !== 'computer') button.prepend(Object.assign(new Image(), { src: flagPicture(flag), alt: '' }));
      const fixed = ready || (who === 'human' && isReady), move = () => send({ type: 'takeSeat', side: on, seat: at });
      button.disabled = fixed;
      if (who === 'you') {
        button.draggable = !fixed;
        button.title = fixed ? '' : 'Drag your name to another place, or click that place';
      } else {
        button.title = fixed ? '' : who === 'empty' ? 'Click to move here' : 'Click to trade places';
        button.onclick = move;
        if (!fixed) button.ondragover = (event) => { event.preventDefault(); button.classList.add('over'); };
        button.ondragleave = () => button.classList.remove('over');
        button.ondrop = (event) => { event.preventDefault(); move(); };
      }
      button.setAttribute('aria-pressed', String(who === 'you'));
      team.append(button);
    }
    return team;
  }));
  $('move-hint').hidden = ready;
}
function showLobby(lobby: Extract<ServerMessage, { type: 'lobby' }>) {
  ready = lobby.ready;
  map = lobby.map;
  taken = lobby.taken;
  Object.assign(flags, { first: lobby.flags, seat: lobby.seats.find(({ who }) => who === 'you')?.seat ?? 0 });
  if (lobby.slots !== armySize) changeArmy(lobby.slots);
  resize(reserves, lobby.reserveSlots);
  $('slots').classList.toggle('many', lobby.slots > SLOTS);
  if (nation !== lobby.nation) { nation = lobby.nation; field.prepare(nation); wearColors(nation); }
  showSeats(lobby);
  const uneven = map === 'random' ? undefined : MAPS[map].uneven, fixed = !lobby.host || lobby.locked;
  $('role-choice').hidden = !uneven;
  for (const [role, button] of roleButtons) {
    button.setAttribute('aria-pressed', String((role === 'defend') === (lobby.side === uneven?.defender)));
    button.disabled = fixed;
  }
  $('map-about').textContent = mapInfo(map).about;
  const pressed: [HTMLButtonElement, boolean][] = [
    ...mapButtons.map(([id, b]): [HTMLButtonElement, boolean] => [b, id === map]), ...forecastButtons.map(([id, b]): [HTMLButtonElement, boolean] => [b, id === lobby.forecast]), ...hourButtons.map(([night, b]): [HTMLButtonElement, boolean] => [b, night === lobby.night]),
    ...sizeButtons.map(([big, b]): [HTMLButtonElement, boolean] => [b, big === lobby.testing]), ...modeButtons.map(([id, b]): [HTMLButtonElement, boolean] => [b, id === lobby.mode]),
  ];
  for (const [button, isChosen] of pressed) {
    button.setAttribute('aria-pressed', String(isChosen));
    button.disabled = fixed;
  }
  const empty = lobby.seats.filter(({ who }) => who === 'empty').length, others = lobby.seats.filter(({ who }) => who === 'human'), computers = lobby.seats.some(({ who }) => who === 'computer');
  for (const [id, button] of difficultyButtons) {
    button.setAttribute('aria-pressed', String(id === lobby.difficulty));
    button.disabled = ready || !(empty || computers);
  }
  $('friend').hidden = !(empty || computers) || (!lobby.host && others.length > 0);
  showParty(lobby.host);
  $('status').textContent = (partyNews && `${partyNews} `) + (empty
    ? cameFromFailedJoin && !others.length ? "Couldn't reach that game. Check the invite, and that your friend's game is open." : `${empty === 1 ? 'One place is' : `${empty} places are`} still empty. Create a party for your friends, or pick a difficulty to add ${empty === 1 ? 'a computer' : 'computers'}.`
    : ready ? 'Waiting for the others to get ready.'
    : others.length ? `${others.every((seat) => seat.ready) ? 'Everyone else is ready.' : 'Everyone is here.'}${lobby.host ? '' : ' The host chooses the battlefield.'}`
    : lobby.difficulty === 'idle' ? 'The enemy army will stand still. Press To battle to start.' : 'Press To battle to start.');
  if (!$('lobby').hidden) showSlots();
}

let loading = false;
/** Loads everything the battle needs behind a curtain. The countdown waits until both players are done. */
async function loadBattle() {
  loading = true;
  $('loading').hidden = false;
  for (const done of field.load(armies)) {
    $('loading').querySelector('p')!.textContent = `Drawing up the armies: ${Math.round(done * 100)}%`;
    await new Promise((resume) => setTimeout(resume));
  }
  loading = false;
  $('loading').querySelector('p')!.textContent = 'Waiting for the other players';
  send({ type: 'loaded' });
}

// --- Battle display
/** Half a golden laurel wreath, curving up from the bottom. */
const LAUREL = `<svg class="laurel" viewBox="0 0 60 120" aria-hidden="true"><path d="M56 114C22 104 8 66 26 10" />${Array.from({ length: 8 }, (_, i) => {
  const t = 0.1 + i * 0.12, u = 1 - t; // along the stem
  const x = u ** 3 * 56 + 3 * u * u * t * 22 + 3 * u * t * t * 8 + t ** 3 * 26, y = u ** 3 * 114 + 3 * u * u * t * 104 + 3 * u * t * t * 66 + t ** 3 * 10;
  return [-1, 1].map((side) => `<ellipse cx="0" cy="-10" rx="4.6" ry="11" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${(-62 + t * 78 + side * 40).toFixed(0)})" />`).join('');
}).join('')}</svg>`;
const known = (man: Recruit) => nameOf(army.get(man.id) ?? man, nations[side][man.seat]); // as he was when he joined, whatever he does now
const called = (man: Recruit) => known(man).name;
const from = (man: Recruit) => `${called(man)}, from ${known(man).town}`;
const jobOf = ({ role, type }: Recruit) => role === 'guard' ? 'bodyguard' : role === 'flag' ? 'flag bearer' : role === 'crew' ? 'gunner'
  : type === 'riflemen' ? 'rifleman' : type === 'mercenaries' ? 'mercenary' : type === 'sabers' ? 'swordsman' : type === 'lancers' ? 'lancer' : type === 'band' ? 'bandsman' : type === 'sappers' ? 'sapper' : 'infantryman';
/** Your man who has taken down the most enemies. You and the cannon don't count. */
function bravest(): Recruit | undefined {
  return [...army.values()].filter((man) => man.role !== 'gun' && man.role !== 'leader' && kills.has(man.id)).sort((a, b) => kills.get(b.id)! - kills.get(a.id)!)[0];
}
/** Writes down who fought and who fell. */
function keepRoll({ recruits, kills: made, deaths }: BattleView) {
  for (const man of recruits) if (man.side === side && man.seat === seat) army.set(man.id, man);
  for (const id of made) kills.set(id, (kills.get(id) ?? 0) + 1);
  fallen.push(...deaths.map((id) => army.get(id)).filter((man) => man !== undefined));
}
/** The end of the battle: your bravest man, and everyone who didn't come back. */
function showRoll() {
  const best = bravest(), count = best && kills.get(best.id)!;
  $('bravest').textContent = best ? `Your bravest: ${from(best)}, ${jobOf(best)}. He took down ${count} ${count === 1 ? 'enemy' : 'enemies'} and ${fallen.includes(best) ? 'did not come back' : 'lived to tell of it'}.` : '';
  $('fallen').hidden = !fallen.length;
  $('fallen').querySelector('summary')!.textContent = `The men you lost (${fallen.length})`;
  $('fallen').querySelector('ul')!.replaceChildren(...fallen.map((man) => {
    const line = document.createElement('li'), about = document.createElement('small');
    about.textContent = man.role === 'leader' ? ' the general' : ` ${jobOf(man)}, ${nameOf(man, nations[side][man.seat]).town}`;
    line.append(man.role === 'leader' ? 'You,' : called(man), about);
    return line;
  }));
}
/** Shows news across the screen for a few seconds, under the flags of the regiments it is about. */
function announce(text: string, news: 'good' | 'bad' | 'sky' = 'bad', bearers: Recruit[] = []) {
  const notice = $('notice');
  notice.textContent = text;
  if (bearers.length) {
    const flags = bearers.slice(0, 3).map(({ type, banner, seat: whose }) => `<span class="colors"><img src="${flagPicture(nations[side][whose], type, banner)}" alt=""></span>`).join('');
    notice.insertAdjacentHTML('afterbegin', `<div class="trophy">${LAUREL}${flags}${LAUREL}</div>`);
  }
  notice.classList.remove('shown');
  notice.classList.toggle('good', news === 'good');
  notice.classList.toggle('sky', news === 'sky');
  void notice.offsetWidth; // restarts the animation
  notice.classList.add('shown');
}
let lastBeat = 0;
/** Counts down with a drum beat, then sounds the horn. */
function showCountdown(b: BattleView) {
  const seconds = Math.ceil(b.countdown);
  const big = $('countdown');
  if (seconds > 0 && seconds !== lastBeat) {
    lastBeat = seconds;
    big.hidden = false;
    big.textContent = String(seconds);
    big.classList.remove('beat');
    void big.offsetWidth; // restarts the animation
    big.classList.add('beat');
    field.sound.beat();
  } else if (seconds === 0 && lastBeat > 0) {
    lastBeat = 0;
    big.hidden = true;
    field.sound.horn();
  }
}
let commanded: number[] | null = null;
/** Says so when a teammate's army becomes yours, or yours his. */
function showTeam({ commands, winner }: BattleView) {
  const before = commanded;
  commanded = commands;
  if (!before || winner || commands.length === before.length) return;
  const teammate = armies.find((a) => a.side === side && a.seat !== seat)?.name || 'Your teammate';
  if (!commands.length) { selected.clear(); announce(`You no longer lead your army. ${teammate} commands it now`, 'bad'); }
  else announce(`${teammate} is out of the fight. His army is yours now`, 'bad');
}
const NO_DRAW: BattleView['draw'] = { offer: null, ready: false, agreed: false };
let lastDraw = NO_DRAW;
let letters = 0; // which text the next offer of a draw has. It starts from the battle's seed and counts every offer, so both generals read the same
const PLACES: Partial<Record<MapId, string>> = { village: 'in the streets', city: 'in the streets', stronghold: 'before the farm walls', redoubt: 'on the hill', ridge: 'on the ridges', pass: 'among the rocks', plains: 'on the plains', dunes: 'among the dunes', snowfields: 'in the snowfields' };
/** Where the fallen lie, as a general would write it. */
function whereTheyLie(): string {
  const { desert, ice, snowy, marshes, river } = field.ground.spec;
  return PLACES[battleMap] ?? (desert ? 'in the dunes' : ice ? 'on the ice' : snowy ? 'in the snow' : marshes.length ? 'in the marsh' : river ? 'along the river' : 'in the field');
}
const letter = new Letter($('desk')), writtenNow = () => `after ${$('clock').textContent}`;
const writer = (of: Side): Writer => { const on = armies.filter((a) => a.side === of); return { name: on.map((a) => a.name).filter(Boolean).join(' and '), nation: on[0].nation }; };
/** What the letter that offers a draw says, from one side to the other. */
const drawLetter = (from: Side) => ({ about: 'draw' as const, where: whereTheyLie(), from: writer(from), to: writer(otherSide(from)), time: writtenNow() });
/** Keeps the draw button up to date, and shows the letters that go back and forth. */
function showDraw({ draw, countdown, surrendered }: BattleView) {
  const { offer, ready, agreed } = draw, was = lastDraw, them = otherSide(side);
  lastDraw = draw;
  drawButton.disabled = surrendered !== null || countdown > 0 || agreed || offer === 'yours' || (offer === null && !ready);
  drawButton.classList.toggle('asked', offer === 'theirs');
  drawButton.title = offer === 'theirs' ? 'The enemy offers a draw' : 'Write to the enemy that nobody has to win. If he agrees, the battle is over';
  if (offer && offer !== was.offer) {
    const which = letters++;
    if (offer === 'theirs') {
      letter.open({
        ...drawLetter(them), which, comes: 'sealed', choices: [
          { label: 'Agree', act: () => send({ type: 'command', ids: [], command: { kind: 'agree' } }) }, { label: 'Tear it up', quiet: true, act: () => send({ type: 'command', ids: [], command: { kind: 'refuse' } }) },
          { label: 'Later', quiet: true, act: () => letter.putAway() },
        ],
      });
      announce('The enemy has sent you a letter', 'sky');
    } else {
      if (letter.about === 'draw') letter.arrive(writtenNow()); else letter.open({ ...drawLetter(side), which, comes: 'open' }); // your ally wrote it
      letter.leave(3500);
    }
  } else if (was.offer && !offer) {
    const by = writer(was.offer === 'yours' ? them : side);
    if (agreed) { letter.agree(by); announce('A draw. The battle is over', 'sky'); field.sound.horn(); }
    else { letter.tear(by, letters); field.sound.tear(); if (was.offer === 'yours') announce('The enemy refuses. Fight on', 'bad'); }
  }
  const text = agreed ? 'A draw' : offer === 'theirs' ? (letter.about !== 'draw' ? 'Read the letter' : letter.isFolded ? 'Open the letter' : 'Answer the letter') : offer === 'yours' ? 'Waiting for an answer' : 'Offer a draw', label = drawButton.querySelector('span')!;
  if (label.textContent !== text) label.textContent = text;
}
let storming = false;
/** Says so when the weather turns, and what it means. */
function showWeather({ storm }: BattleView) {
  const { snowy, desert } = field.ground.spec, now = storm > (storming ? 0.2 : 0.4);
  if (now !== storming) announce(!now ? 'The sky is clearing' : snowy ? 'A blizzard: you can hardly see' : desert ? 'A sandstorm: you can hardly see' : 'Rain: more muskets will misfire', 'sky');
  storming = now;
  $('storm').hidden = !now;
  $('storm').textContent = snowy ? 'Blizzard' : desert ? 'Sandstorm' : 'Rain';
}
function showHud(b: BattleView) {
  showWeather(b);
  const seconds = Math.floor(b.time);
  $('clock').textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  $<HTMLProgressElement>('health').value = b.health;
  $('health').classList.toggle('low', b.health < 0.4);
  $<HTMLProgressElement>('morale').value = b.morale;
  $('morale').classList.toggle('low', b.morale < 0.35);
  showDraw(b);
  if (b.surrendered && !surrender.disabled) {
    const them = otherSide(side);
    if (b.surrendered !== side) letter.open({ about: 'surrender', which: battleSeed, where: whereTheyLie(), from: writer(them), to: writer(side), time: writtenNow(), comes: 'sealed', choices: [{ label: 'Accept his sword', act: () => letter.agree(writer(side)) }] });
    else if (letter.about === 'surrender') letter.arrive(writtenNow());
    else letter.clear();
    announce(b.surrendered === side ? 'You have surrendered' : 'The enemy surrenders!', b.surrendered === side ? 'bad' : 'good');
  }
  surrender.disabled = b.surrendered !== null || !b.commands.length;
  reinforce.hidden = b.reserves === 0;
  reinforce.disabled = b.countdown > 0;
  reinforce.title = 'A fresh legion marches in out of the mist, behind your starting corner';
  if (b.winner) showFinale(b.winner, b);
}
function showFinale(winner: Outcome, b: BattleView) {
  selected.clear();
  housePlan.open(null);
  letter.putAway();
  $('hud').hidden = $('orders').hidden = $('general-orders').hidden = $('war-map').hidden = $('legions').hidden = true;
  field.celebrate(winner, side);
  showResult(winner === 'draw' ? 'Draw' : winner === side ? 'Victory' : 'Defeat', b.reason);
  $('watch').hidden = false;
  $('result').classList.add('finale');
  $('result').classList.toggle('won', winner === side);
  $('result').classList.toggle('drawn', winner === 'draw');
  $('tally').textContent = `${$('clock').textContent} fought  ·  Your casualties: ${b.casualties.yours}  ·  Enemy casualties: ${b.casualties.theirs}`;
  showRoll();
  if (winner === side && field.bestMoment) $('rematch').textContent = 'Next';
}
function showResult(outcome: string, reason: string) {
  $('result').className = 'panel';
  $('tally').textContent = $('bravest').textContent = '';
  $('fallen').hidden = $('watch').hidden = true;
  $('rematch').textContent = 'Back to the lobby';
  $('outcome').textContent = outcome;
  $('reason').textContent = reason;
  $('result').hidden = false;
}

// --- Orders
type Action = Command['kind'] | Formation | 'general' | 'build';

// The general's own decisions
const labelled = (id: string, icon: string, label: string, key = '') => {
  const button = $<HTMLButtonElement>(id);
  button.innerHTML = ICONS[icon]; // our own drawings, never anyone's input
  button.append(Object.assign(document.createElement('span'), { textContent: label }));
  if (key) button.append(Object.assign(document.createElement('kbd'), { textContent: key }));
  return button;
};
const reinforce = labelled('reinforce', 'reinforce', 'Call reinforcements', 'H');
function callReinforcements() {
  if (!battle || battle.winner || battle.countdown > 0 || !battle.reserves) return;
  send({ type: 'command', ids: [], command: { kind: 'reinforce' } });
  field.sound.horn();
  announce('Reinforcements are marching in', 'good');
}
reinforce.onclick = () => { callReinforcements(); reinforce.blur(); };
const drawButton = labelled('draw', 'draw', 'Offer a draw', 'Y');
/** Writes to the enemy, or takes up his letter. Nothing is sent or agreed on before he has clicked below it. */
function writeOrRead() {
  if (!battle || battle.winner || drawButton.disabled) return;
  if (battle.draw.offer === 'theirs') {
    if (letter.about !== 'draw') letter.reopen(); else if (letter.isFolded) letter.unfold();
  } else if (letter.about !== 'draw') letter.open({
    ...drawLetter(side), which: letters, comes: 'unsigned', choices: [
      { label: 'Sign and send', act: () => { letter.sign(); send({ type: 'command', ids: [], command: { kind: 'draw' } }); } }, { label: 'Tear it up', quiet: true, act: () => letter.putAway() },
    ],
  });
}
drawButton.onclick = () => { writeOrRead(); drawButton.blur(); };
const surrender = labelled('surrender', 'surrender', 'Surrender');
/** He has to sign a letter first: to the enemy, or to his ally, who then leads both armies. */
surrender.onclick = () => {
  surrender.blur();
  if (!battle || battle.winner || battle.surrendered) return;
  const ally = field.ally(), heir = ally && armies.find((a) => a.side === side && a.seat === ally.recruit.seat), me = armies.find((a) => a.side === side && a.seat === seat)!;
  letter.open({
    about: heir ? 'farewell' : 'surrender', which: battleSeed, where: whereTheyLie(), from: heir ? me : writer(side), to: heir ?? writer(otherSide(side)), time: writtenNow(), comes: 'unsigned',
    choices: [{ label: 'Sign and send', act: () => { letter.sign(); send({ type: 'surrender' }); if (heir) setTimeout(() => { if (letter.about === 'farewell') letter.putAway(); }, 3000); } }, { label: 'Tear it up', quiet: true, act: () => letter.putAway() }],
  });
};

const ACTIONS: { action: Action; key: string; label: string; hint: string }[] = [
  { action: 'ready', key: 'R', label: 'Ready', hint: 'Halt and raise muskets' },
  { action: 'aim', key: 'T', label: 'Aim', hint: 'Take aim. Get ready first. With mortars: choose any place to shell, even one you can’t see into' },
  { action: 'fire', key: 'F', label: 'Fire', hint: 'Fire. Aim first' },
  { action: 'reload', key: 'G', label: 'Reload', hint: 'Load again after firing. Muskets take about 4 seconds, rifles longer' },
  { action: 'atWill', key: 'V', label: 'Fire at will', hint: 'Let them aim, fire and reload on their own' },
  { action: 'charge', key: 'B', label: 'Charge', hint: 'Run at the nearest enemy with bayonets, swords or lances' },
  { action: 'line', key: 'L', label: 'Line', hint: 'Everyone selected forms one line, one man deep' },
  { action: 'column', key: 'C', label: 'Column', hint: 'Marches faster, but few can fire and cannon hurt more' },
  { action: 'square', key: 'Z', label: 'Square', hint: 'Stops cavalry. Slow to move' },
  { action: 'skirmish', key: 'K', label: 'Skirmish', hint: 'Spread out: much harder to shoot, but cavalry cuts them down' },
  { action: 'face', key: 'N', label: 'Face enemy', hint: 'Turn toward the nearest enemy you can see, in the same formation' },
  { action: 'build', key: 'O', label: 'Build', hint: 'Choose something for your sappers to build, then click where it goes' },
  { action: 'stop', key: 'X', label: 'Stop', hint: 'Halt and shoulder arms' },
  { action: 'general', key: 'Space', label: 'You', hint: 'Find and select yourself' },
];
/** Which group each button belongs to, in the order they are pressed. */
const GROUPS: [string, Action[]][] = [['drill', ['ready', 'aim', 'fire', 'reload', 'atWill']], ['formations', ['line', 'column', 'square', 'skirmish', 'face']], ['orders-other', ['charge', 'build', 'stop', 'general']]];
const isFormation = (action: Action): action is Formation => (FORMATIONS as readonly string[]).includes(action);
const buttons = new Map(GROUPS.flatMap(([group, actions]) => actions.map((action) => {
  const { key, label, hint } = ACTIONS.find((one) => one.action === action)!, button = Object.assign(document.createElement('button'), { type: 'button', title: hint, className: action });
  button.innerHTML = ICONS[action];
  button.append(Object.assign(document.createElement('span'), { textContent: label }), Object.assign(document.createElement('kbd'), { textContent: key }));
  button.onclick = () => { perform(action); button.blur(); };
  $(group).append(button);
  return [action, button] as const;
})));

function orderSelected(command: Command, ids = [...selected]) {
  if (!ids.length || !battle || battle.winner) return;
  send({ type: 'command', ids, command });
  tutorial.heard(command, chosen());
}
const chosen = () => field.mine(side).filter((f) => selected.has(f.recruit.id));
const allAtWill = (men: Figure[]) => men.length > 0 && men.every((f) => f.atWill);
const isSapper = (f: Figure) => f.recruit.type === 'sappers';
/** How much more these legions can build together. */
const buildsLeft = (sappers: Figure[]) => (battle?.legions ?? []).reduce((left, [id, , works]) => left + (sappers.some((f) => f.recruit.regiment === id) ? works : 0), 0);

const OUT_OF_TIMBER = 'These sappers are out of timber. Right-click a tree to chop it';
/** What they heap up a wall of here. */
const heap = () => (field.ground.spec.snowy ? 'snow' : field.ground.spec.desert ? 'sand' : 'earth');
const GOING = { dig: 'Your sappers are going to build a wall', stakes: 'Your sappers are going to plant stakes', bridge: 'Your sappers are going to build a bridge', break: 'Your sappers are going to break the wall', chop: 'Your sappers are going to chop trees for timber' };
type Building = 'dig' | 'stakes' | 'bridge' | 'chop';
const BUILDINGS: { building: Building; label: string; about: string }[] = [
  { building: 'dig', label: 'Earth wall', about: 'Cover from bullets, with a ditch in front. R turns it' },
  { building: 'stakes', label: 'Sharpened stakes', about: 'No horse or man gets through, but bullets do. R turns them' },
  { building: 'bridge', label: 'Bridge', about: 'A timber bridge over the river' },
  { building: 'chop', label: 'Chop trees', about: 'Each tree gives timber to build one more thing' },
];
const isTurned = (building: Building) => building === 'dig' || building === 'stakes';
/** What he is choosing a place for, where he pressed the mouse to turn it, and which way he turned it with R. */
let placing: { building: Building; from: Point | null; heading?: number } | null = null;
const buildingButtons = BUILDINGS.map(({ building, label, about }) => {
  const button = Object.assign(document.createElement('button'), { type: 'button' });
  button.innerHTML = ICONS[building];
  button.append(Object.assign(document.createElement('b'), { textContent: label }), Object.assign(document.createElement('small'), { textContent: about }));
  button.onclick = () => { placing = placing?.building === building ? null : { building, from: null }; button.blur(); showBuildMenu(); };
  return { building, button };
});
const buildsNote = document.createElement('p');
$('build-menu').append(buildsNote, ...buildingButtons.map(({ button }) => button));
function openBuildMenu(open: boolean) {
  const sappers = chosen().filter(isSapper);
  if (open && !sappers.length) return;
  $('build-menu').hidden = !open;
  if (!open) placing = null;
  showBuildMenu();
}
function showBuildMenu() {
  if (!$('build-menu').hidden) {
    const left = buildsLeft(chosen().filter(isSapper));
    buildsNote.textContent = placing ? `Click ${placing.building === 'chop' ? 'a tree' : 'where it goes'}${isTurned(placing.building) ? ', R to turn it' : ''}. Right-click or Esc to cancel` : !left ? 'Out of timber. Chop trees to build more' : `They can build ${left} more ${left === 1 ? 'thing' : 'things'}`;
    for (const { building, button } of buildingButtons) {
      button.setAttribute('aria-pressed', String(placing?.building === building));
      button.hidden = (building === 'bridge' && !field.ground.spec.river) || (building === 'chop' && !field.ground.trees.length);
      if (building === 'dig') button.querySelector('b')!.textContent = { earth: 'Earth wall', snow: 'Snow wall', sand: 'Sand wall' }[heap()];
      button.disabled = building !== 'chop' && !left;
    }
  }
  buttons.get('build')!.setAttribute('aria-pressed', String(!$('build-menu').hidden));
  if (!placing) { field.showPlan(null); $('field').classList.remove('placing', 'unfit'); }
}
/** Whether he is choosing where his mortars shoot. */
let aiming = false;
const isMortar = (f: Figure) => f.recruit.type === 'mortars';
function aimMortars(on: boolean) {
  aiming = on && chosen().some(isMortar);
  if (aiming) openBuildMenu(false);
  else { field.showAim(null); $('field').classList.remove('placing'); }
  buttons.get('aim')!.setAttribute('aria-pressed', String(aiming));
  showSelection();
}
/** How far around a place the shells of these mortars may come down. They scatter most where no enemy is in sight. */
function scatter(at: Point): { wide: number; inRange: boolean } {
  const guns = chosen().filter((f) => isMortar(f) && f.recruit.role === 'gun'), away = guns.reduce((sum, f) => sum + Math.hypot(f.x - at.x, f.z - at.z), 0) / Math.max(1, guns.length), { range, minRange } = STATS.mortars;
  const enemy = field.nearestEnemy(side, at), isWatched = enemy && Math.hypot(enemy.x - at.x, enemy.z - at.z) < SHELL.watched;
  return { wide: (SHELL.spread + Math.max(minRange, Math.min(range, away)) * SHELL.spreadPerMeter) * (isWatched ? 1 : SHELL.unseen), inRange: away <= range && away >= minRange };
}
const pickMen = (men: Figure[]) => { selected.clear(); for (const f of men) selected.add(f.recruit.id); showSelection(); housePlan.show(field.ground, field.mine(side), selected); };
const housePlan = new HousePlan($('house-plan'), {
  pick: pickMen,
  name: (man) => called(man.recruit),
  post: (man, window) => { orderSelected({ kind: 'window', window }, [man.recruit.id]); field.sound.order('roll', ownNation()); pickMen([man]); },
  leave: (men, house) => {
    const door = field.ground.atDoor(house, 6);
    orderSelected({ kind: 'move', ...door }, men.map((f) => f.recruit.id));
    field.sound.order('march', ownNation());
  },
});
const SNAPS = 16; // how far from the river the pointer may be for a bridge
/** The order that would build it where the pointer is, and what that looks like. */
function plan(): { command: Command; site: Parameters<typeof field.showPlan>[0]; fits: boolean } | null {
  const at = placing && field.groundAt(mouse.x, mouse.y), sappers = chosen().filter(isSapper);
  if (!placing || !at || !sappers.length) return null;
  const { ground } = field, men = { x: sappers.reduce((sum, f) => sum + f.x, 0) / sappers.length, z: sappers.reduce((sum, f) => sum + f.z, 0) / sappers.length };
  if (placing.building === 'chop') {
    const tree = field.treeAt(mouse.x, mouse.y);
    return tree && { command: { kind: 'chop', x: tree.x, z: tree.z }, site: null, fits: true };
  }
  if (placing.building === 'bridge') {
    const site = ground.bridgeSite(at, men, SNAPS);
    return site && { command: { kind: 'bridge', x: (site.from.x + site.to.x) / 2, z: (site.from.z + site.to.z) / 2 }, site: [{ from: site.from, to: site.to }, [], true], fits: true };
  }
  // It faces the way he drags or turned it, or else the enemy, or away from the men.
  const { x, z } = placing.from ?? at, turned = placing.from && Math.hypot(at.x - x, at.z - z) > 1.5, enemy = field.nearestEnemy(side, { x, z });
  const [from, to] = turned ? [{ x, z }, at] : enemy ? [{ x, z }, enemy] : [men, { x, z }], heading = (!turned && placing.heading) || Math.atan2(to.x - from.x, to.z - from.z);
  const bank = ground.bankSite({ x, z }, heading), fits = isRoomy(bank);
  return { command: { kind: 'dig', x, z, heading, stakes: placing.building === 'stakes' }, site: [null, bank.filter((part) => part.fits || !fits).map(({ from, to, ditch }) => ({ from, to, ditch })), fits, placing.building === 'stakes'], fits };
}
/** He let go of the mouse: that is where it goes. */
function place() {
  const planned = plan();
  if (!planned?.fits) { placing!.from = null; return announce(placing!.building === 'bridge' ? 'A bridge has to go over the river' : placing!.building === 'chop' ? 'Click the trunk of a tree' : 'There is no room for it here'); }
  orderSelected(planned.command, chosen().filter(isSapper).map((f) => f.recruit.id));
  announce(GOING[placing!.building], 'good');
  field.sound.order('roll', ownNation());
  openBuildMenu(false);
}
const armed = (f: Figure) => f.recruit.role === 'gun' || (isMusketeer(f.recruit.type) && f.recruit.role === 'soldier');

/** Selects your general and brings the camera to him. */
function findGeneral() {
  const you = field.leader(side);
  if (!you) return;
  selected.clear();
  selected.add(you.recruit.id);
  field.lookAt({ x: you.x, z: you.z });
  showSelection();
}

/** As many voices as men charge. */
function soundCharge() {
  const men = chosen().filter((f) => !isBattery(f.recruit.type) && f.recruit.type !== 'band' && f.recruit.role !== 'flag');
  field.sound.charge(men.length, new Set(men.map((f) => f.recruit.regiment)).size);
}
function perform(action: Action) {
  if (action === 'general') return findGeneral();
  if (!selected.size) return;
  if (action === 'aim' && chosen().some(isMortar)) { // mortars take aim at a place, and the others as usual
    const others = chosen().filter((f) => !isMortar(f));
    if (others.length && !aiming) orderSelected({ kind: 'aim' }, others.map((f) => f.recruit.id));
    return aimMortars(!aiming);
  }
  if (isFormation(action)) orderSelected({ kind: 'form', formation: action });
  else if (action === 'atWill') orderSelected({ kind: 'atWill', on: !allAtWill(chosen().filter(armed)) });
  else if (action === 'stop' || action === 'face' || action === 'ready' || action === 'aim' || action === 'fire' || action === 'reload' || action === 'charge') orderSelected({ kind: action });
  else if (action === 'build') { aimMortars(false); openBuildMenu(!!$('build-menu').hidden); }
  // The men's own guns answer the rest of the drill.
  const canCharge = () => field.seesEnemies(side) && chosen().some((f) => !isBattery(f.recruit.type) && f.recruit.type !== 'band');
  if (action === 'fire') field.sound.order(action, ownNation());
  else if (action === 'charge') { if (canCharge()) soundCharge(); }
  else if (isFormation(action) || action === 'stop' || action === 'face') field.sound.order('roll', ownNation());
}

/** Lists who is selected and lights up the next step of the drill. */
const HIGH_GROUND = 2; // how far above the plain counts as worth mentioning
/** Tells the player when most of the men he has selected stand on useful ground. */
function groundUnder(men: Figure[]): string {
  const { ground } = field, most = (test: (f: Figure) => boolean) => men.filter(test).length > men.length / 2;
  return most((f) => ground.rise(f) > HIGH_GROUND) ? '. On high ground' : most((f) => ground.footing(f) === 'marsh') ? '. Slowed by the marsh' : most((f) => ground.isInHollow(f)) ? '. Down in a hollow, hard to see and to hit' : most((f) => ground.inWoods(f)) ? '. Under cover of the woods' : most((f) => ground.wallsNear(f, WALL_SHELTER).length > 0) ? '. At a stone wall' : '';
}
/** Who the one selected man is. A cannon has no name, but it does have a score. */
function aboutOne({ recruit, pose }: Figure): string {
  const down = kills.get(recruit.id) ?? 0, score = down ? `. Enemies down: ${down}` : '';
  if (recruit.role === 'gun') return `1 ${recruit.type === 'mortars' ? 'mortar' : 'cannon'}${score}${field.needsCrew(field.figure(recruit.id)!) ? '. It needs more men: select infantry and right-click it' : ''}`;
  const doing = pose === 'aim' ? ', aiming' : pose === 'reload' ? ', reloading' : pose === 'empty' ? ', needs to reload' : '';
  return `${from(recruit)}: ${jobOf(recruit)}${doing}${score}`;
}
function showSelection() {
  const men = chosen();
  const guns = men.filter(armed);
  const count = (test: (f: Figure) => boolean) => men.filter(test).length;
  const parts = [
    [count((f) => f.recruit.role === 'leader'), 'general'], [count((f) => f.recruit.role === 'guard'), 'bodyguards'],
    [count((f) => f.recruit.type === 'infantry'), 'infantry'], [count((f) => f.recruit.type === 'riflemen'), 'riflemen'], [count((f) => f.recruit.type === 'mercenaries'), 'mercenaries'], [count((f) => f.recruit.type === 'sappers'), 'sappers'], [count((f) => isMounted(f.recruit.type) && f.recruit.type !== 'general'), 'cavalry'],
    [count((f) => isBattery(f.recruit.type) && f.recruit.role !== 'gun'), 'crew'], [count((f) => f.recruit.role === 'gun' && f.recruit.type === 'artillery'), 'cannon'], [count((f) => f.recruit.role === 'gun' && f.recruit.type === 'mortars'), 'mortars'],
    [count((f) => f.recruit.type === 'band'), 'bandsmen'],
  ].filter(([n]) => n).map(([n, name]) => `${n} ${name}`);
  const doing = (['ready', 'aim', 'empty', 'reload'] as const).map((pose) => [guns.filter((f) => f.pose === pose).length, { ready: 'ready', aim: 'aiming', empty: 'need to reload', reload: 'reloading' }[pose]] as const)
    .filter(([n]) => n).map(([n, name]) => `${n} ${name}`);
  $('chosen').textContent = aiming ? 'Click where the shells should land. Right-click or Esc to cancel' : men.length === 1 && men[0].recruit.role === 'leader' ? 'You, the general. Your bodyguards follow you.' : men.length === 1 ? aboutOne(men[0]) + groundUnder(men) : men.length ? parts.join(', ') + (doing.length ? `: ${doing.join(', ')}` : '') + groundUnder(men) + (men.some((f) => f.recruit.type === 'mortars') ? '. Press Aim to choose a place to shell' : '') + (men.every(isSapper) ? '. Press Build to choose what they build, or right-click a wall to break it or a tree to chop it' : '') : 'Drag to select soldiers. Click a flag bearer to select his whole legion.';
  $('help').hidden = men.length > 0;
  const most = (pose: string) => guns.length > 0 && guns.filter((f) => f.pose === pose).length > guns.length / 2;
  const next: Action | null = guns.length > 0 && guns.every(isMortar) ? 'aim' : most('march') ? 'ready' : most('ready') ? 'aim' : most('aim') ? 'fire' : most('empty') ? 'reload' : null;
  for (const [action, button] of buttons) {
    button.disabled = men.length === 0 && action !== 'general';
    button.classList.toggle('next', action === next);
    if (action === 'build') button.hidden = !men.some(isSapper);
  }
  if (!men.some(isSapper)) openBuildMenu(false);
  buttons.get('atWill')!.setAttribute('aria-pressed', String(allAtWill(guns)));
}
showSelection();
wearColors(nation);

// --- Mouse and keyboard
const canvas = $('field');
const dragBox = $('drag-box');
const mouse = { x: innerWidth / 2, y: innerHeight / 2, inside: false };
const keys = new Set<string>();
let dragStart: { x: number; y: number } | null = null;

const dragRect = () => ({
  left: Math.min(dragStart!.x, mouse.x), right: Math.max(dragStart!.x, mouse.x),
  top: Math.min(dragStart!.y, mouse.y), bottom: Math.max(dragStart!.y, mouse.y),
});
const isDrag = () => dragStart !== null && Math.hypot(mouse.x - dragStart.x, mouse.y - dragStart.y) > 6;

/** Foot soldiers can take the place of a cannon's fallen crew. */
/** What sappers would do where the pointer is: bridge the river, break down a wall that isn't their own city's, or chop a tree. They leave walls and trees alone if others are selected too, who may want to line them. */
function sapperWork(x: number, y: number): Extract<Command, { kind: 'break' | 'bridge' | 'chop' }> | null {
  const { ground } = field, men = chosen(), to = men.some(isSapper) && field.groundAt(x, y);
  if (!to) return null;
  if (ground.bridgeSite(to, to)) return { kind: 'bridge', ...to };
  const wall = men.every(isSapper) && field.wallAt(x, y);
  if (wall) return wall.rampart && ground.spec.uneven?.defender === side ? null : { kind: 'break', x: wall.x, z: wall.z };
  const tree = men.every(isSapper) && field.treeAt(x, y);
  return tree ? { kind: 'chop', x: tree.x, z: tree.z } : null;
}
/** Sets the sappers among the selected men to work, and says so. Returns whether there was something to do. */
function sendSappers(event: PointerEvent): boolean {
  const work = sapperWork(event.clientX, event.clientY), sappers = chosen().filter(isSapper), others = chosen().filter((f) => !isSapper(f));
  if (!work) return false;
  if (work.kind === 'bridge' && !buildsLeft(sappers)) { announce(OUT_OF_TIMBER); return true; }
  orderSelected(work, sappers.map((f) => f.recruit.id));
  orderSelected({ kind: 'move', x: work.x, z: work.z }, others.map((f) => f.recruit.id));
  announce(GOING[work.kind], 'good');
  field.sound.order('roll', ownNation());
  return true;
}
const canCrew = ({ recruit }: Figure) => recruit.role === 'soldier' && isMusketeer(recruit.type);
addEventListener('pointerdown', () => field.sound.start());
canvas.addEventListener('pointerdown', (event) => {
  Object.assign(mouse, { x: event.clientX, y: event.clientY });
  if (!battle || battle.winner) return;
  if (aiming) { // any place he points at, even one nobody can see
    const at = event.button === 0 && field.groundAt(event.clientX, event.clientY);
    if (at) {
      orderSelected({ kind: 'bombard', ...at }, chosen().filter(isMortar).map((f) => f.recruit.id));
      field.sound.order('fire', ownNation());
      announce('Your mortars are shelling that place', 'good');
    }
    return aimMortars(false);
  }
  if (placing) {
    if (event.button === 0) { placing.from = field.groundAt(event.clientX, event.clientY); canvas.setPointerCapture(event.pointerId); }
    else if (event.button === 2) { placing = null; showBuildMenu(); }
    return;
  }
  if (event.button === 0) {
    dragStart = { x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  } else if (event.button === 2 && !selected.size) { // a look inside
    const garrison = field.garrisonAt(event.clientX, event.clientY).filter((f) => field.obeys(f.recruit));
    if (garrison.length) { housePlan.open(field.holdAt(event.clientX, event.clientY)); pickMen(garrison); }
  } else if (event.button === 2 && selected.size) {
    const target = field.figureAt(event.clientX, event.clientY) ?? field.garrisonAt(event.clientX, event.clientY).find((f) => f.recruit.side !== side); // a house full of enemies stands for them
    if (target && target.recruit.side !== side) {
      orderSelected({ kind: 'attack', regiment: target.recruit.regiment });
      if (chosen().some((f) => isMounted(f.recruit.type) || f.recruit.type === 'mercenaries' || f.recruit.type === 'sappers')) soundCharge(); else field.sound.order('march', ownNation());
    } else if (target && field.obeys(target.recruit) && field.needsCrew(target) && chosen().some(canCrew)) {
      orderSelected({ kind: 'crew', gun: target.recruit.id });
      field.sound.order('march', ownNation());
    } else {
      const destination = field.groundAt(event.clientX, event.clientY);
      if (!destination) return;
      // Cannons sent to a city wall break it down, unless it is their own.
      const { ground } = field;
      if (ground.spec.siege && ground.spec.uneven!.defender !== side && ground.toRampart(destination) < 5 && chosen().some((f) => f.recruit.type === 'artillery')) {
        orderSelected({ kind: 'bombard', ...destination });
        field.sound.order('march', ownNation());
        return;
      }
      const house = chosen().some(canCrew) && field.houseAt(event.clientX, event.clientY);
      if (house) orderSelected({ kind: 'enter', x: house.x, z: house.z });
      else if (sendSappers(event)) return;
      else {
        // Foot soldiers line a low wall. Whoever else is selected goes there as usual.
        const wall = field.wallAt(event.clientX, event.clientY), toWall = wall && !wall.rampart && !wall.stakes ? chosen().filter((f) => isMusketeer(f.recruit.type)) : [];
        if (toWall.length) orderSelected({ kind: 'man', x: wall!.x, z: wall!.z }, toWall.map((f) => f.recruit.id));
        orderSelected({ kind: 'move', ...destination }, chosen().filter((f) => !toWall.includes(f)).map((f) => f.recruit.id));
      }
      field.sound.order('march', ownNation());
    }
  }
});
addEventListener('pointermove', (event) => {
  Object.assign(mouse, { x: event.clientX, y: event.clientY, inside: true });
  dragBox.hidden = !isDrag();
  if (!isDrag()) return;
  const r = dragRect();
  Object.assign(dragBox.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.right - r.left}px`, height: `${r.bottom - r.top}px` });
});
addEventListener('pointerup', (event) => {
  if (event.button === 0 && placing?.from) return place();
  if (event.button !== 0 || !dragStart) return;
  let men: Figure[];
  if (isDrag()) {
    const r = dragRect();
    men = field.inBox(side, r.left, r.top, r.right, r.bottom);
  } else {
    const man = field.figureAt(event.clientX, event.clientY);
    const own = man && field.obeys(man.recruit) && !man.routing ? man : null;
    // A flag stands for its legion, so clicking it selects everyone. So does a house for the men in it.
    const garrison = field.garrisonAt(event.clientX, event.clientY).filter((f) => field.obeys(f.recruit));
    housePlan.open(garrison.length ? field.holdAt(event.clientX, event.clientY) : null);
    men = garrison.length ? garrison : own?.recruit.role === 'flag' ? field.mine(side).filter((f) => f.recruit.regiment === own.recruit.regiment) : own ? [own] : [];
  }
  if (!event.shiftKey) selected.clear();
  for (const man of men) selected.add(man.recruit.id);
  dragStart = null;
  dragBox.hidden = true;
  showSelection();
});
canvas.addEventListener('contextmenu', (event) => event.preventDefault());
canvas.addEventListener('wheel', (event) => { event.preventDefault(); field.zoomBy(event.deltaY); }, { passive: false });
document.addEventListener('mouseleave', () => { mouse.inside = false; });
addEventListener('blur', () => keys.clear());
addEventListener('keyup', (event) => keys.delete(event.key.toLowerCase()));
addEventListener('keydown', (event) => {
  if (event.target instanceof HTMLInputElement) return;
  if (!event.ctrlKey && !event.metaKey) keys.add(event.key.toLowerCase());
  if (placing && isTurned(placing.building) && event.key.toLowerCase() === 'r') { // a bit at a time, or smoothly while he holds it
    const now = plan()?.command;
    if (now?.kind === 'dig') placing.heading = now.heading + (event.repeat ? 0.07 : Math.PI / 12);
    return;
  }
  if (event.repeat) return;
  const key = event.key === ' ' ? 'SPACE' : event.key.toUpperCase();
  if (isWatching()) {
    if (key === 'SPACE') { event.preventDefault(); playOrPause(); }
    else if (key === 'ESCAPE') stopReplay();
    else if (key === 'M') field.sound.toggle();
    return;
  }
  if (/^[1-9]$/.test(key) && battle) {
    if (event.ctrlKey || event.metaKey) { groups.set(key, [...selected]); event.preventDefault(); }
    else if (groups.has(key)) {
      const saved = new Set(groups.get(key));
      selected.clear();
      for (const man of field.mine(side)) if (saved.has(man.recruit.id)) selected.add(man.recruit.id);
      showSelection();
    }
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (key === 'ESCAPE') { aimMortars(false); openBuildMenu(false); housePlan.open(null); }
  if (key === 'M') field.sound.toggle();
  if (key === 'H') callReinforcements();
  if (key === 'Y') writeOrRead();
  const action = ACTIONS.find((a) => a.key.toUpperCase() === key)?.action;
  if (action && battle) { event.preventDefault(); perform(action); }
});
const held = (...names: string[]) => Number(names.some((name) => keys.has(name)));
let last = performance.now(), nextLook = 0, shownTo: Figure | undefined;
/** Floats a word above someone's head. */
function mark(word: HTMLElement, of: Figure | undefined) {
  const at = field.overHead(of);
  word.hidden = !at;
  if (at) word.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -100%)`;
}
function frame(now: number) {
  const dt = (now - last) / 1000;
  last = now;
  if (loading) return void requestAnimationFrame(frame); // all the time goes to loading
  const pan = { x: 0, z: 0 };
  let spin = 0;
  if (battle) {
    const edge = mouse.inside && !dragStart ? edgePan(mouse) : pan;
    pan.x = Math.sign(edge.x + held('d', 'arrowright') - held('a', 'arrowleft'));
    pan.z = Math.sign(edge.z + held('s', 'arrowdown') - held('w', 'arrowup'));
    spin = held('q') - held('e');
  }
  if (aiming) {
    const at = battle && !battle.winner && mouse.inside ? field.groundAt(mouse.x, mouse.y) : null, around = at && scatter(at);
    field.showAim(at, around?.wide, around?.inRange);
    canvas.classList.add('placing');
    if (!battle || battle.winner || !chosen().some(isMortar)) aimMortars(false);
  }
  if (placing) {
    const planned = battle && !battle.winner ? plan() : null;
    field.showPlan(planned?.site ?? null);
    canvas.classList.add('placing');
    canvas.classList.toggle('unfit', !planned?.fits);
    if (!battle || battle.winner) openBuildMenu(false);
  }
  if (replay && isWatching()) {
    replay.advance(Math.min(dt, 0.1), (view) => field.show(view, side, nations, seat));
    field.tempo = replay.tempo;
    const you = opening && field.leader(side);
    if (you) { field.lookAt(you, 40); opening = false; }
    showReplay();
  }
  title.play(dt);
  field.render(dt, now / 1000, selected, pan, spin);
  const fighting = battle && !battle.winner;
  mark($('you'), fighting ? field.leader(side) : undefined);
  mark($('ally'), fighting ? field.ally() : undefined);
  const here = fighting ? tutorial.pointsAt : undefined;
  if (here && here !== shownTo && !field.overHead(here)) field.lookAt(here, 38); // once, if he can't see whom to click
  shownTo = here;
  mark($('click-here'), here);
  if (isWatching()) warMap.draw(field.living(), side, seat, selected, field.viewCorners());
  if (battle && !battle.winner) {
    warMap.draw(field.living(), side, seat, selected, field.viewCorners());
    if (now > nextLook) { // crossed swords over an enemy you could attack
      nextLook = now + 120;
      const under = selected.size && mouse.inside && !dragStart ? field.figureAt(mouse.x, mouse.y) : null;
      canvas.classList.toggle('building', !placing && !under && selected.size > 0 && mouse.inside && !dragStart && sapperWork(mouse.x, mouse.y) !== null);
      canvas.classList.toggle('attacking', !!under && under.recruit.side !== side);
      canvas.classList.toggle('crewing', !!under && field.obeys(under.recruit) && field.needsCrew(under) && chosen().some(canCrew));
    }
  }
  requestAnimationFrame(frame);
}
applySettings();
void title.begin();
goTo(invited ? 'lobby' : 'menu'); // an invite goes straight to the lobby
field.sound.start(); // plays at once in the app; a browser waits for the first click
requestAnimationFrame(frame);
