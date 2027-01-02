import type { WebSocket } from 'ws';
import { Recording } from './recording';
import { DIFFICULTIES, commandArmy, pickArmy, pickReserves, thinksNow, type Difficulty } from '../src/ai';
import { FORMATIONS } from '../src/formation';
import { MAPS, MAP_IDS, type MapId } from '../src/battlefields';
import { MODES, NATIONS, POSES, cleanName, poseOf, type BattleView, type ClientMessage, type Mode, type Muster, type Nation, type Seat, type ServerMessage } from '../src/protocol';
import {
  DRAWN, LEADER_HP, PAIR_SLOTS, PLAIN_ORDERS, RESERVE_SLOTS, SLOTS, TEST_PAIR_SLOTS, TEST_SLOTS, TICK, commandedBy, leaveArmy, areValidReserves, armyMorale, worksOf, choppedTrees, openDoors, firstBanner, hasEnoughFlags, giveOrder, middle, createBattle, finish, surrender, isRouting, isValidLoadout, otherSide, dutyOf, step, stormNow,
  type Battle, type Command, type Events, type Loadout, type Side,
} from '../src/sim';
import { distance } from '../src/map';
import { FORECASTS, forecastWeather, type Forecast } from '../src/weather';

const PATIENCE = 90; // seconds to wait for a slow computer to load
const newSeed = () => Math.floor(Math.random() * 2 ** 31);
/** The tutorial: a small army against one that stands still, this close by, on open ground. */
const LESSON: { map: MapId; yours: Loadout; theirs: Loadout; apart: number } = { map: 'plains', yours: ['infantry', 'infantry', 'sabers', 'mortars', 'sappers'], theirs: ['infantry', 'infantry', 'infantry'], apart: 45 };
const QUIET: Events = { shots: [], deaths: [], clashes: [], flags: [], marks: [], kills: [], parries: [], crews: [], blasts: [] };

interface Player {
  socket: WebSocket | null; // null for the computer
  side: Side;
  seat: number; // 0, or 1 for the second general of a pair
  name: string; // '' until he gives one
  nation: Nation; // his from the moment he picks it, so nobody else can
  choice: { loadout: Loadout; reserves: Loadout } | null; // null until ready
  introduced: Set<number>; // men this player has been told about
}

export class Room {
  private players: Player[] = []; // the first one is the host
  private battle: Battle | null = null;
  private recording = new Recording(); // of this battle, or of the last one
  private audience = new Set<number>(); // the men it has shown already
  private timer: NodeJS.Timeout | undefined;
  private loading = new Set<Player>(); // who the battle still waits for
  private ticks = 0;
  private mode: Mode = '1v1';
  private pair: Side = 'west'; // where the two of a 2 v 1 are
  private map: MapId = 'forest';
  private forecast: Forecast = 'surprise';
  private night = false;
  private testing = false; // larger armies
  private difficulty: Difficulty = 'medium'; // of the computers, if any are playing

  private beforeLesson: (() => void) | null = null; // puts the lobby back the way it was

  get isEmpty() { return !this.players.some((p) => p.socket); }

  // --- Seats

  private generalsOn(side: Side) { return this.mode === '2v2' || (this.mode === '2v1' && side === this.pair) ? 2 : 1; }
  /** Every place on the field, one side after the other. */
  private places(): { side: Side; seat: number }[] {
    return (['west', 'east'] as const).flatMap((side) => Array.from({ length: this.generalsOn(side) }, (_, seat) => ({ side, seat })));
  }
  private at({ side, seat }: { side: Side; seat: number }) { return this.players.find((p) => p.side === side && p.seat === seat); }
  /** A free place, first against the others, or one that a computer can give up. */
  private freePlace() {
    const count = (side: Side) => this.players.filter((p) => p.side === side && p.socket).length;
    const open = this.places().filter((place) => !this.at(place)?.socket).sort((a, b) => count(a.side) - count(b.side));
    return open.find((place) => !this.at(place)) ?? open[0];
  }
  private freeNation(): Nation {
    const free = (Object.keys(NATIONS) as Nation[]).filter((nation) => !this.players.some((p) => p.nation === nation));
    return free[Math.floor(Math.random() * free.length)];
  }
  private sit(place: { side: Side; seat: number }, socket: WebSocket | null, nation: Nation): Player {
    this.players = this.players.filter((p) => p !== this.at(place)); // a computer makes room
    const player: Player = { ...place, name: '', socket, nation, choice: null, introduced: new Set() };
    this.players.push(player);
    return player;
  }
  /** Teammates may share a nation, but enemies may not. Whoever came later picks another. */
  private keepNationsApart() {
    this.players.forEach((p, i) => { if (this.players.slice(0, i).some((other) => other.side !== p.side && other.nation === p.nation)) p.nation = this.freeNation(); });
  }
  private slotsOf({ side }: Player) { return this.generalsOn(side) === 2 ? (this.testing ? TEST_PAIR_SLOTS : PAIR_SLOTS) : this.testing ? TEST_SLOTS : SLOTS; }
  /** One against two gets as many reinforcements as they do together. */
  private reservesOf({ side }: Player) { return this.generalsOn(otherSide(side)) > this.generalsOn(side) ? RESERVE_SLOTS * 2 : RESERVE_SLOTS; }
  private partnerOf(player: Player) { return this.players.find((p) => p !== player && p.side === player.side); }

  join(socket: WebSocket): boolean {
    const place = this.freePlace();
    if (!place || this.battle) return false;
    const player = this.sit(place, socket, this.players.some((p) => p.nation === 'france') ? this.freeNation() : 'france');
    socket.on('message', (raw) => {
      const message = parse(raw.toString());
      if (message) this.handle(player, message);
    });
    this.sendLobby();
    return true;
  }

  leave(socket: WebSocket) {
    const leaver = this.players.find((p) => p.socket === socket);
    if (!leaver) return;
    this.players = this.players.filter((p) => p !== leaver);
    if (this.isEmpty) { clearInterval(this.timer); return; } // only computers are left, and nobody is watching
    if (this.battle && !this.battle.winner) {
      if (!this.battle.surrender && leaveArmy(this.battle, leaver.side, leaver.seat)) { // his teammate fights on
        if (this.loading.delete(leaver) && !this.loading.size) this.begin();
        return;
      }
      const { surrender: given } = this.battle; // an army that has already surrendered stays beaten
      if (this.battle.draw.ends !== null) finish(this.battle, 'draw', DRAWN);
      else finish(this.battle, otherSide(given?.side ?? leaver.side), given?.reason ?? `${leaver.name || 'The enemy commander'} left the field.`);
      this.endBattle(QUIET);
    } else if (!this.battle) {
      this.sendLobby();
    }
  }

  private handle(player: Player, message: ClientMessage) {
    if (message.type === 'command') {
      const seats = this.battle && commandedBy(this.battle, player.side, player.seat);
      if (seats?.length && Array.isArray(message.ids) && isValidCommand(message.command)) giveOrder(this.battle!, player.side, message.ids, message.command, seats);
      return;
    }
    if (message.type === 'loaded') {
      if (this.loading.delete(player) && !this.loading.size) this.begin();
      return;
    }
    if (message.type === 'surrender') {
      if (!this.battle || this.battle.winner || !commandedBy(this.battle, player.side, player.seat).length) return;
      if (leaveArmy(this.battle, player.side, player.seat)) return; // his teammate takes over
      surrender(this.battle, player.side, `${player.name || NATIONS[player.nation].name} has surrendered.`);
      if (this.battle.winner) this.endBattle(QUIET);
      return;
    }
    if (message.type === 'replay') {
      if (this.battle && !this.battle.winner) return; // it would show where the enemy is
      this.recording.all.forEach((part, i, { length }) => send(player, { type: 'replay', part, last: i === length - 1 }));
      return;
    }
    if (message.type === 'rematch') {
      if (this.battle?.winner) this.reopen();
      return;
    }
    if (message.type === 'leaveTutorial') {
      if (this.beforeLesson) this.reopen();
      return;
    }
    if (this.battle) return;
    if (message.type === 'tutorial') return this.teach(player);

    if (message.type === 'addComputer') {
      if (player.choice || !DIFFICULTIES.includes(message.difficulty)) return;
      this.difficulty = message.difficulty; // choosing again changes it
      for (const place of this.places()) if (!this.at(place)) this.sit(place, null, this.freeNation());
    } else if (message.type === 'chooseMap') {
      if (!this.mayChooseField(player) || !MAP_IDS.includes(message.map)) return;
      this.map = message.map;
    } else if (message.type === 'chooseMode') {
      if (!this.mayChooseField(player) || !Object.hasOwn(MODES, message.mode)) return;
      const humans = this.players.filter((p) => p.socket), before = this.mode, computers = this.players.length > humans.length;
      this.mode = message.mode;
      if (humans.length > this.places().length) { this.mode = before; return; }
      // Everyone who can keeps his place, and the others find a new one.
      this.pair = player.side;
      const kept = humans.filter((p) => this.places().some((place) => place.side === p.side && place.seat === p.seat));
      this.players = kept;
      for (const p of humans) if (!kept.includes(p)) { Object.assign(p, this.freePlace()); this.players.push(p); }
      this.players.sort((a, b) => humans.indexOf(a) - humans.indexOf(b)); // the host stays the host
      if (computers) for (const place of this.places()) if (!this.at(place)) this.sit(place, null, this.freeNation());
    } else if (message.type === 'takeSeat') {
      const place = this.places().find(({ side, seat }) => side === message.side && seat === message.seat), there = place && this.at(place);
      if (!place || there === player || player.choice || there?.choice) return; // nobody is moved once he is ready
      if (there) { there.side = player.side; there.seat = player.seat; } // they swap, whether he is a computer or a friend
      player.side = place.side;
      player.seat = place.seat;
    } else if (message.type === 'chooseNation') {
      if (player.choice || !Object.hasOwn(NATIONS, message.nation)) return;
      const same = this.players.filter((p) => p !== player && p.nation === message.nation);
      if (!same.some((p) => p.socket && p.side !== player.side)) {
        player.nation = message.nation;
        for (const p of same) if (!p.socket) p.nation = this.freeNation(); // a computer picks another
      } // the lobby also puts a refused pick back
    } else if (message.type === 'chooseName') {
      player.name = cleanName(message.name);
    } else if (message.type === 'chooseRole') {
      const uneven = this.map === 'random' ? undefined : MAPS[this.map].uneven;
      if (!this.mayChooseField(player) || !uneven || (player.side === uneven.defender) === (message.role === 'defend')) return;
      for (const p of this.players) p.side = otherSide(p.side);
      this.pair = otherSide(this.pair);
    } else if (message.type === 'unready') {
      player.choice = null;
    } else if (message.type === 'chooseWeather') {
      if (!this.mayChooseField(player) || !FORECASTS.includes(message.forecast)) return;
      this.forecast = message.forecast;
    } else if (message.type === 'chooseNight') {
      if (!this.mayChooseField(player)) return;
      this.night = message.night === true;
    } else if (message.type === 'chooseTesting') {
      if (!this.mayChooseField(player)) return;
      this.testing = message.testing === true;
    } else if (message.type === 'ready') {
      if (!Object.hasOwn(NATIONS, message.nation) || !isValidLoadout(message.loadout, this.slotsOf(player)) || !areValidReserves(message.reserves, this.reservesOf(player)) || !hasEnoughFlags([...message.loadout, ...message.reserves])) {
        return send(player, { type: 'error', message: 'That army is not allowed.', fatal: false });
      }
      if (this.players.some((p) => p.side !== player.side && p.nation === message.nation)) {
        return send(player, { type: 'error', message: 'An enemy already chose that nation.', fatal: false });
      }
      const partner = this.partnerOf(player);
      if (partner?.choice && partner.nation === message.nation && !hasEnoughFlags([...partner.choice.loadout, ...partner.choice.reserves, ...message.loadout, ...message.reserves])) {
        return send(player, { type: 'error', message: `You and your teammate have too many legions of one kind for the flags of ${NATIONS[message.nation].name}. Change a legion, or pick another nation.`, fatal: false });
      }
      player.nation = message.nation;
      player.choice = { loadout: message.loadout, reserves: message.reserves };
    } else return;
    this.keepNationsApart(); // someone may have changed sides
    this.sendLobby();
    if (message.type === 'ready') this.startIfReady();
  }

  /** Back to the lobby, after a battle. */
  private reopen() {
    clearInterval(this.timer);
    this.loading.clear();
    this.battle = null;
    this.beforeLesson?.();
    this.beforeLesson = null;
    for (const p of this.players) p.choice = null;
    this.sendLobby();
  }
  private teach(player: Player) {
    if (this.players.some((p) => p !== player && p.socket)) return;
    const { players, mode, map, forecast, night, testing, difficulty } = this, { side, seat, nation } = player;
    this.beforeLesson = () => { Object.assign(this, { players: this.players.includes(player) ? players : [], mode, map, forecast, night, testing, difficulty }); Object.assign(player, { side, seat, nation }); };
    Object.assign(this, { players: [player], mode: '1v1', map: LESSON.map, forecast: 'clear', night: false, testing: false, difficulty: 'idle' });
    Object.assign(player, { side: 'west', seat: 0 });
    player.choice = { loadout: LESSON.yours, reserves: [] };
    this.sit({ side: 'east', seat: 0 }, null, this.freeNation()).choice = { loadout: LESSON.theirs, reserves: [] };
    this.startIfReady();
    // They wait nearby, so that nobody has to march across the whole map first.
    const { soldiers } = this.battle!, at = (side: Side) => middle(soldiers.filter((s) => s.side === side && s.type === 'infantry')), you = at('west'), they = at('east'), closer = 1 - LESSON.apart / distance(you, they);
    for (const s of soldiers) if (s.side === 'east') { s.x += (you.x - they.x) * closer; s.z += (you.z - they.z) * closer; }
  }

  private seed = newSeed(); // of the next battle, known early so the lobby can show which flags it deals
  /** The host picks the map and the weather, until someone has chosen an army for them. */
  private mayChooseField(player: Player) { return player === this.players[0] && !this.players.some((p) => p.choice); }

  private startIfReady() {
    if (this.players.length < this.places().length || this.players.some((p) => p.socket && !p.choice)) return;
    for (const p of this.players) p.choice ??= { loadout: pickArmy(this.difficulty, this.slotsOf(p)), reserves: pickReserves(this.difficulty, this.reservesOf(p)) };
    const { seed } = this, mapSeed = Math.floor(Math.random() * 2 ** 31);
    const of = (part: 'loadout' | 'reserves') => {
      const on = (side: Side) => this.players.filter((p) => p.side === side).sort((a, b) => a.seat - b.seat).map((p) => p.choice![part]);
      return { west: on('west'), east: on('east') };
    };
    const oneNation = (side: Side) => { const [first, second] = this.players.filter((p) => p.side === side); return first.nation === second?.nation; };
    this.battle = createBattle(of('loadout'), seed, this.map, of('reserves'), mapSeed, { west: oneNation('west'), east: oneNation('east') });
    this.seed = newSeed();
    this.battle.night = this.night;
    this.battle.weather = forecastWeather(this.forecast, Math.random);
    for (const p of this.players) p.introduced.clear();
    this.recording = new Recording();
    this.audience.clear();
    const armies = this.players.map(({ side, seat, name, nation, choice }): Muster => ({ side, seat, name, nation, types: [...new Set([...choice!.loadout, ...choice!.reserves].filter((slot) => slot !== null))] }));
    for (const p of this.players) send(p, { type: 'start', side: p.side, seat: p.seat, armies, map: this.map, mapSeed, night: this.night, lesson: this.beforeLesson !== null });
    this.loading = new Set(this.players.filter((p) => p.socket));
    this.timer = setTimeout(() => this.begin(), PATIENCE * 1000);
  }
  private begin() {
    clearTimeout(this.timer);
    this.loading.clear();
    this.timer = setInterval(() => this.tick(), TICK * 1000);
  }

  private tick() {
    if (this.battle!.countdown === 0 && thinksNow(this.difficulty, this.ticks++, TICK)) {
      for (const p of this.players) if (!p.socket) commandArmy(this.battle!, p.side, this.difficulty, p.seat, !!this.partnerOf(p)?.socket);
    }
    const events = step(this.battle!, TICK);
    if (this.battle!.winner) this.endBattle(events);
    else this.sendState(events);
  }

  private endBattle(events: Events) {
    clearInterval(this.timer);
    this.loading.clear();
    this.sendState(events);
  }

  private sendState(events: Events) {
    if (this.battle!.countdown === 0) this.recording.add(viewFor(this.battle!, { side: 'west', seat: 0, introduced: this.audience }, events, true));
    for (const p of this.players) if (p.socket) send(p, { type: 'state', view: viewFor(this.battle!, p, events) });
  }

  private sendLobby() {
    const locked = this.players.some((p) => p.choice);
    for (const p of this.players) {
      const seats = this.places().map((place): Seat => {
        const there = this.at(place);
        return { ...place, who: !there ? 'empty' : there === p ? 'you' : there.socket ? 'human' : 'computer', name: there?.name ?? '', nation: there?.nation ?? null, ready: !!there && (!there.socket || there.choice !== null) };
      });
      send(p, {
        type: 'lobby', side: p.side, flags: firstBanner(this.seed), ready: p.choice !== null, nation: p.nation, taken: this.players.filter((other) => other.side !== p.side && other.socket).map((other) => other.nation),
        mode: this.mode, seats, slots: this.slotsOf(p), reserveSlots: this.reservesOf(p), difficulty: this.players.some((other) => !other.socket) ? this.difficulty : null,
        map: this.map, forecast: this.forecast, night: this.night, testing: this.testing, host: p === this.players[0], locked,
      });
    }
  }
}

function send(player: Player, message: ServerMessage) {
  const { socket } = player;
  if (socket && socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}

function parse(raw: string): ClientMessage | null {
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

/** Only what this player's men can see, or everything for the recording. Hidden enemies never leave the server before the battle is over. */
function viewFor(battle: Battle, player: Pick<Player, 'side' | 'seat' | 'introduced'>, events: Events, everything = false): BattleView {
  const visible = battle.soldiers.filter((s) => everything || s.side === player.side || battle.seen[player.side].has(s.id));
  const recruits = visible.filter((s) => !player.introduced.has(s.id));
  for (const s of recruits) player.introduced.add(s.id);
  const ids = new Set(visible.map((s) => s.id)), own = new Set(visible.filter((s) => s.side === player.side).map((s) => s.id));
  const round = (n: number) => Math.round(n * 100) / 100, commands = commandedBy(battle, player.side, player.seat);
  return {
    recruits: recruits.map(({ id, side, type, role, regiment, seat, banner, height }) => ({ id, side, type, role, regiment, seat, banner, height: round(height) })),
    commands,
    men: visible.map((s) => [
      s.id, round(s.x), round(s.z), round(s.heading + s.glance), POSES.indexOf(poseOf(s)), isRouting(battle, s) ? 1 : 0, s.atWill ? 1 : 0, dutyOf(battle, s),
    ]),
    shots: events.shots.filter((shot) => ids.has(shot.from))
      .map((shot) => ({ ...shot, x: round(shot.x), z: round(shot.z), heading: round(shot.heading), reach: round(shot.reach) })),
    deaths: events.deaths.filter((id) => player.introduced.has(id)),
    kills: events.kills.filter(({ by, of }) => own.has(by) && player.introduced.has(of)).map(({ by }) => by),
    blasts: events.blasts,
    crews: visible.filter((s) => events.crews.includes(s.id)).map(({ id, side, type, role, regiment, seat, banner, height }) => ({ id, side, type, role, regiment, seat, banner, height })),
    parries: events.parries.filter((id) => ids.has(id)),
    clashes: events.clashes.slice(0, 6),
    flags: events.flags.filter(({ by }) => player.introduced.has(by)),
    marks: events.marks,
    countdown: battle.countdown, time: battle.time, storm: Math.round(stormNow(battle) * 100) / 100, health: Math.max(0, battle.leaders[player.side][player.seat].hp) / LEADER_HP,
    surrendered: battle.surrender?.side ?? null, wind: round(battle.wind.bearing), draw: { offer: !battle.draw.offer ? null : battle.draw.offer.side === player.side ? 'yours' : 'theirs', ready: battle.time >= battle.draw.next, agreed: battle.draw.ends !== null },
    morale: armyMorale(battle, player.side),
    works: worksOf(battle), chopped: choppedTrees(battle), doors: openDoors(battle), legions: [...battle.regiments.values()].filter((r) => r.side === player.side && commands.includes(r.seat) && r.type !== 'general').map((r) => [r.id, Math.round(Math.max(0, r.morale)), r.works]), reserves: battle.reserves[player.side].filter(({ seat }) => commands.includes(seat)).length, casualties: { yours: battle.casualties[player.side], theirs: battle.winner ? battle.casualties[otherSide(player.side)] : null }, winner: battle.winner, reason: battle.reason,
  };
}

function isValidCommand(value: unknown): value is Command {
  if (typeof value !== 'object' || value === null) return false;
  const c = value as Command;
  if (c.kind === 'move' || c.kind === 'bombard' || c.kind === 'enter' || c.kind === 'man' || c.kind === 'break' || c.kind === 'bridge' || c.kind === 'chop') return Number.isFinite(c.x) && Number.isFinite(c.z);
  if (c.kind === 'dig') return [c.x, c.z, c.heading].every(Number.isFinite) && typeof c.stakes === 'boolean';
  if (c.kind === 'attack') return Number.isInteger(c.regiment);
  if (c.kind === 'window') return Number.isInteger(c.window);
  if (c.kind === 'crew') return Number.isInteger(c.gun);
  if (c.kind === 'form') return FORMATIONS.includes(c.formation);
  if (c.kind === 'atWill') return typeof c.on === 'boolean';
  return (PLAIN_ORDERS as readonly string[]).includes(c.kind);
}
