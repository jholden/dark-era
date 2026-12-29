import { Field, edgePan } from './field';
import { NATIONS, type ClientMessage, type Nation, type ServerMessage } from './protocol';
import {
  BUDGET, CAPTURE_SECONDS, STATS, UNIT_TYPES, isValidLoadout, loadoutCost,
  type Battle, type Loadout, type Order, type Side,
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
let battle: Battle | null = null;
let coats: Record<Side, number> = { attacker: 0, defender: 0 };
let fatalError = false;

socket.onmessage = (event) => {
  const message: ServerMessage = JSON.parse(event.data);
  if (message.type === 'lobby') showLobby(message);
  else if (message.type === 'start') {
    side = message.side;
    coats = { attacker: NATIONS[message.nations.attacker].color, defender: NATIONS[message.nations.defender].color };
    $('role').textContent = `${NATIONS[message.nations[side]].name}, ${side === 'attacker' ? 'take the hill' : 'hold the hill'}`;
    $('lobby').hidden = true;
    $('hud').hidden = $('help').hidden = false;
    field.lookAt({ x: side === 'attacker' ? -35 : 28, z: 5 });
  } else if (message.type === 'state') {
    battle = message.battle;
    field.setUnits(battle.units, coats);
    field.showShots(message.shots);
    const commandable = new Set(battle.units.filter((u) => !u.routing).map((u) => u.id));
    for (const id of selected) if (!commandable.has(id)) selected.delete(id);
    showHud(battle);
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
  infantry: 'Holds ground and stops cavalry',
  cavalry: 'Fast. Runs down guns and shaken infantry',
  artillery: 'Long range. Helpless up close',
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
  $('hud').hidden = $('help').hidden = $('result').hidden = true;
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
function showHud(b: Battle) {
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

// --- Battle controls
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

function orderSelected(orderFor: (unitId: number) => Order) {
  if (selected.size) send({ type: 'order', orders: [...selected].map((unitId) => ({ unitId, order: orderFor(unitId) })) });
}

canvas.addEventListener('pointerdown', (event) => {
  if (!battle || battle.winner) return;
  if (event.button === 0) {
    dragStart = { x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  } else if (event.button === 2) {
    const target = field.unitAt(event.clientX, event.clientY);
    if (target && target.side !== side) return orderSelected(() => ({ kind: 'attack', targetId: target.id }));
    const destination = field.groundAt(event.clientX, event.clientY);
    if (!destination) return;
    // Keep the group's shape: every unit shifts by the same amount.
    const group = battle.units.filter((u) => selected.has(u.id));
    const center = {
      x: group.reduce((sum, u) => sum + u.x, 0) / group.length,
      z: group.reduce((sum, u) => sum + u.z, 0) / group.length,
    };
    orderSelected((unitId) => {
      const unit = group.find((u) => u.id === unitId)!;
      return { kind: 'move', x: destination.x + unit.x - center.x, z: destination.z + unit.z - center.z };
    });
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
  const r = dragRect();
  const clicked = field.unitAt(event.clientX, event.clientY);
  const units = isDrag() ? field.unitsInBox(r.left, r.top, r.right, r.bottom) : clicked ? [clicked] : [];
  if (!event.shiftKey) selected.clear();
  for (const unit of units) if (unit.side === side && !unit.routing) selected.add(unit.id);
  dragStart = null;
  dragBox.hidden = true;
});
canvas.addEventListener('contextmenu', (event) => event.preventDefault());
canvas.addEventListener('wheel', (event) => { event.preventDefault(); field.zoomBy(event.deltaY); }, { passive: false });
document.addEventListener('mouseleave', () => { mouse.inside = false; });
addEventListener('blur', () => keys.clear());
addEventListener('keyup', (event) => keys.delete(event.key));
addEventListener('keydown', (event) => {
  keys.add(event.key);
  if (battle && event.key.toLowerCase() === 's') orderSelected(() => ({ kind: 'idle' }));
});

let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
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
