import { Field, edgePan } from './field';
import type { Figure } from './army';
import { NATIONS, type BattleView, type ClientMessage, type Nation, type ServerMessage } from './protocol';
import {
  BUDGET, CAPTURE_SECONDS, STATS, UNIT_TYPES, isValidLoadout, loadoutCost, type Command, type Loadout, type Side,
} from './sim';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// --- Connection. The room name lives in the URL, so the page link is the invite.
const url = new URL(location.href);
if (!url.searchParams.has('room')) {
  url.searchParams.set('room', Math.random().toString(36).slice(2, 10).padEnd(4, '0'));
  history.replaceState(null, '', url);
}
const invite = new URL(url);
invite.searchParams.delete('unreachable');
$<HTMLInputElement>('link').value = invite.href;
const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
const socket = new WebSocket(`${scheme}://${location.host}/ws?room=${encodeURIComponent(url.searchParams.get('room')!)}`);
const send = (message: ClientMessage) => socket.send(JSON.stringify(message));

const cameFromFailedJoin = url.searchParams.has('unreachable');

const field = new Field($<HTMLCanvasElement>('field'));
const selected = new Set<number>();
let side: Side = 'attacker';
let battle: BattleView | null = null; // the latest news, or null in the lobby
let nations: Record<Side, Nation> = { attacker: 'france', defender: 'britain' };
const groups = new Map<string, number[]>(); // Ctrl+number selections
let fatalError = false;

socket.onmessage = (event) => {
  const message: ServerMessage = JSON.parse(event.data);
  if (message.type === 'lobby') showLobby(message);
  else if (message.type === 'start') {
    side = message.side;
    nations = message.nations;
    groups.clear();
    $('role').textContent = `${NATIONS[message.nations[side]].name}, ${side === 'attacker' ? 'take the hill' : 'hold the hill'}`;
    $('lobby').hidden = true;
    $('hud').hidden = $('orders').hidden = false;
    field.lookAt({ x: side === 'attacker' ? -40 : 36, z: 3 });
  } else if (message.type === 'state') {
    battle = message.view;
    field.show(battle, side, nations);
    const commandable = new Set(field.mine(side).map((f) => f.recruit.id));
    for (const id of selected) if (!commandable.has(id)) selected.delete(id);
    showHud(battle);
    showSelection();
  } else {
    $('status').textContent = message.message;
    fatalError ||= message.fatal;
  }
};
socket.onclose = () => {
  if (!fatalError) $('status').textContent = 'Connection lost. Press Ctrl+N (Cmd+N on a Mac) for a new game.';
  for (const id of ['ready', 'swap', 'computer']) $<HTMLButtonElement>(id).disabled = true;
  if (battle && !battle.winner) showResult('Connection lost', 'Press Ctrl+N (Cmd+N on a Mac) for a new game.');
  $('rematch').hidden = true;
};

// --- Lobby
const loadout: Loadout = { infantry: 5, cavalry: 2, artillery: 1 };
const DESCRIPTIONS = {
  infantry: '24 muskets. Forms squares to stop cavalry',
  cavalry: '12 riders. Fast, and deadly to anyone not in square',
  artillery: '2 guns, 8 crew. Long range, helpless up close',
};
for (const [id, nation] of Object.entries(NATIONS)) {
  const label = document.createElement('label');
  const input = Object.assign(document.createElement('input'), { type: 'radio', name: 'nation', value: id, checked: id === 'france' });
  label.append(input, ` ${nation.name}`);
  $('nations').append(label);
}
const refreshers = UNIT_TYPES.map((type) => {
  const row = document.createElement('div');
  row.className = 'unit-row';
  const text = document.createElement('div');
  const name = type[0].toUpperCase() + type.slice(1);
  text.append(`${name} (${STATS[type].cost})`, document.createElement('br'), Object.assign(document.createElement('small'), { textContent: DESCRIPTIONS[type] }));
  const count = document.createElement('output');
  const change = (by: number, symbol: string, verb: string) => {
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: symbol });
    button.setAttribute('aria-label', `${verb} ${type}`);
    button.onclick = () => { loadout[type] += by; refreshLoadout(); };
    return button;
  };
  const fewer = change(-1, '−', 'Remove');
  const more = change(1, '+', 'Add');
  const controls = document.createElement('div');
  controls.append(fewer, count, more);
  row.append(text, controls);
  $('loadout').append(row);
  return () => {
    count.textContent = String(loadout[type]);
    fewer.disabled = loadout[type] === 0;
    more.disabled = loadoutCost(loadout) + STATS[type].cost > BUDGET;
  };
});
let ready = false;
function refreshLoadout() {
  refreshers.forEach((refresh) => refresh());
  $('budget').textContent = `${BUDGET - loadoutCost(loadout)} of ${BUDGET} points left`;
  $<HTMLButtonElement>('ready').disabled = ready || !isValidLoadout(loadout);
}
refreshLoadout();

$('join').onsubmit = (event) => {
  event.preventDefault();
  const invite = new URL($<HTMLInputElement>('join-link').value);
  if (invite.protocol === 'http:' && invite.searchParams.has('room')) location.href = invite.href;
  else $('status').textContent = 'That is not a Dark Era invite.';
};
$('computer').onclick = () => send({ type: 'addComputer' });
$('swap').onclick = () => send({ type: 'swapSides' });
$('ready').onclick = () => {
  const nation = document.querySelector<HTMLInputElement>('input[name=nation]:checked')!.value as Nation;
  send({ type: 'ready', nation, loadout });
};
$('rematch').onclick = () => send({ type: 'rematch' });

function showLobby(lobby: Extract<ServerMessage, { type: 'lobby' }>) {
  battle = null;
  selected.clear();
  field.clear();
  ready = lobby.ready;
  $('lobby').hidden = false;
  $('hud').hidden = $('orders').hidden = $('result').hidden = true;
  $('side').textContent = lobby.side === 'attacker'
    ? 'You are attacking. Take the hill before time runs out.'
    : 'You are defending. Hold the hill until time runs out.';
  $<HTMLFieldSetElement>('nations').disabled = $<HTMLFieldSetElement>('loadout').disabled = ready;
  $<HTMLButtonElement>('swap').disabled = ready || lobby.opponentNation !== null;
  refreshLoadout();
  $('computer').hidden = $('friend').hidden = lobby.opponent !== 'none';
  $('status').textContent = lobby.opponent === 'none'
    ? cameFromFailedJoin ? "Couldn't reach that game. Check the invite, and that your friend's game is open." : 'Waiting for an opponent to join.'
    : lobby.opponent === 'computer' ? 'You are fighting the computer. Press Ready to start.'
    : lobby.opponentNation ? `Your opponent is ready as ${NATIONS[lobby.opponentNation].name}.`
    : ready ? 'Waiting for your opponent to get ready.' : 'Your opponent is here.';
}

// --- Battle display
function showHud(b: BattleView) {
  const seconds = Math.ceil(b.timeLeft);
  $('clock').textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  $<HTMLProgressElement>('capture').value = b.capture / CAPTURE_SECONDS;
  if (b.winner) showResult(b.winner === side ? 'Victory' : 'Defeat', b.reason);
}
function showResult(outcome: string, reason: string) {
  $('outcome').textContent = outcome;
  $('reason').textContent = reason;
  $('result').hidden = false;
}

// --- Orders
type Action = Command['kind'] | 'line' | 'column' | 'square';
const ACTIONS: { action: Action; key: string; label: string; hint: string }[] = [
  { action: 'ready', key: 'R', label: 'Ready', hint: 'Halt and raise muskets' },
  { action: 'aim', key: 'A', label: 'Aim', hint: 'Take aim. Get ready first' },
  { action: 'fire', key: 'F', label: 'Fire', hint: 'Fire, then reload for 4 seconds. Aim first' },
  { action: 'atWill', key: 'V', label: 'Fire at will', hint: 'Let them work through the drill on their own' },
  { action: 'line', key: 'L', label: 'Line', hint: 'Two ranks. Most firepower' },
  { action: 'column', key: 'C', label: 'Column', hint: 'Marches faster, but few can fire and cannon hurt more' },
  { action: 'square', key: 'Q', label: 'Square', hint: 'Stops cavalry. Slow to move' },
  { action: 'stop', key: 'S', label: 'Stop', hint: 'Halt and shoulder arms' },
];
const buttons = new Map(ACTIONS.map(({ action, key, label, hint }) => {
  const button = Object.assign(document.createElement('button'), { type: 'button', title: hint });
  button.append(label, Object.assign(document.createElement('kbd'), { textContent: key }));
  button.onclick = () => { perform(action); button.blur(); };
  $('buttons').append(button);
  return [action, button] as const;
}));

function orderSelected(command: Command) {
  if (selected.size && battle && !battle.winner) send({ type: 'command', ids: [...selected], command });
}
const chosen = () => field.mine(side).filter((f) => selected.has(f.recruit.id));
const allAtWill = (men: Figure[]) => men.length > 0 && men.every((f) => f.atWill);
const armed = (f: Figure) => f.recruit.role === 'gun' || (f.recruit.type === 'infantry' && f.recruit.role === 'soldier');

function perform(action: Action) {
  if (!selected.size) return;
  if (action === 'line' || action === 'column' || action === 'square') orderSelected({ kind: 'form', formation: action });
  else if (action === 'atWill') orderSelected({ kind: 'atWill', on: !allAtWill(chosen().filter(armed)) });
  else if (action === 'stop' || action === 'ready' || action === 'aim' || action === 'fire') orderSelected({ kind: action });
  field.sound.drum(action === 'fire' ? [0] : action === 'square' ? [0, 0.1, 0.2, 0.3, 0.4] : [0, 0.14]);
}

/** Lists who is selected and lights up the next step of the drill. */
function showSelection() {
  const men = chosen();
  const guns = men.filter(armed);
  const count = (test: (f: Figure) => boolean) => men.filter(test).length;
  const parts = [
    [count((f) => f.recruit.type === 'infantry'), 'infantry'], [count((f) => f.recruit.type === 'cavalry'), 'cavalry'],
    [count((f) => f.recruit.type === 'artillery' && f.recruit.role !== 'gun'), 'crew'], [count((f) => f.recruit.role === 'gun'), 'cannon'],
  ].filter(([n]) => n).map(([n, name]) => `${n} ${name}`);
  const doing = (['ready', 'aim', 'reload'] as const).map((pose) => [guns.filter((f) => f.pose === pose).length, { ready: 'ready', aim: 'aiming', reload: 'reloading' }[pose]] as const)
    .filter(([n]) => n).map(([n, name]) => `${n} ${name}`);
  $('chosen').textContent = men.length ? parts.join(', ') + (doing.length ? `: ${doing.join(', ')}` : '') : 'Drag to select soldiers. Double-click one to select his legion.';
  const most = (pose: string) => guns.length > 0 && guns.filter((f) => f.pose === pose).length > guns.length / 2;
  const next: Action | null = most('march') ? 'ready' : most('ready') ? 'aim' : most('aim') ? 'fire' : null;
  for (const [action, button] of buttons) {
    button.disabled = men.length === 0;
    button.classList.toggle('next', action === next);
  }
  buttons.get('atWill')!.setAttribute('aria-pressed', String(allAtWill(guns)));
}
showSelection();

// --- Mouse and keyboard
const canvas = $('field');
const dragBox = $('drag-box');
const mouse = { x: innerWidth / 2, y: innerHeight / 2, inside: false };
const keys = new Set<string>();
let dragStart: { x: number; y: number } | null = null;
let lastClick = { regiment: -1, at: 0 };

const dragRect = () => ({
  left: Math.min(dragStart!.x, mouse.x), right: Math.max(dragStart!.x, mouse.x),
  top: Math.min(dragStart!.y, mouse.y), bottom: Math.max(dragStart!.y, mouse.y),
});
const isDrag = () => dragStart !== null && Math.hypot(mouse.x - dragStart.x, mouse.y - dragStart.y) > 6;

addEventListener('pointerdown', () => field.sound.start());
canvas.addEventListener('pointerdown', (event) => {
  Object.assign(mouse, { x: event.clientX, y: event.clientY });
  if (!battle || battle.winner) return;
  if (event.button === 0) {
    dragStart = { x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  } else if (event.button === 2 && selected.size) {
    const target = field.figureAt(event.clientX, event.clientY);
    if (target && target.recruit.side !== side) orderSelected({ kind: 'attack', regiment: target.recruit.regiment });
    else {
      const destination = field.groundAt(event.clientX, event.clientY);
      if (!destination) return;
      orderSelected({ kind: 'move', ...destination });
    }
    field.sound.drum([0, 0.09, 0.18]);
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
  if (event.button !== 0 || !dragStart) return;
  let men: Figure[];
  if (isDrag()) {
    const r = dragRect();
    men = field.inBox(side, r.left, r.top, r.right, r.bottom);
  } else {
    const man = field.figureAt(event.clientX, event.clientY);
    const own = man && man.recruit.side === side && !man.routing ? man : null;
    const regiment = own?.recruit.regiment ?? -1;
    const double = own && lastClick.regiment === regiment && performance.now() - lastClick.at < 350;
    men = double ? field.mine(side).filter((f) => f.recruit.regiment === regiment) : own ? [own] : [];
    lastClick = { regiment, at: performance.now() };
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
addEventListener('keyup', (event) => keys.delete(event.key));
addEventListener('keydown', (event) => {
  if (event.target instanceof HTMLInputElement) return;
  keys.add(event.key);
  if (event.repeat) return;
  const key = event.key.toUpperCase();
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
  if (key === 'M') toggleSound();
  const action = ACTIONS.find((a) => a.key === key)?.action;
  if (action && battle) perform(action);
});
function toggleSound() { $('sound').textContent = field.sound.toggle() ? 'Sound off' : 'Sound on'; }
$('sound').onclick = () => { toggleSound(); $('sound').blur(); };

let last = performance.now();
function frame(now: number) {
  const dt = (now - last) / 1000;
  last = now;
  const pan = { x: 0, z: 0 };
  if (battle) {
    const edge = mouse.inside && !dragStart ? edgePan(mouse) : pan;
    pan.x = Math.sign(edge.x + Number(keys.has('ArrowRight')) - Number(keys.has('ArrowLeft')));
    pan.z = Math.sign(edge.z + Number(keys.has('ArrowDown')) - Number(keys.has('ArrowUp')));
  }
  field.render(dt, now / 1000, selected, pan);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
