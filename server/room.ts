import type { WebSocket } from 'ws';
import { DIFFICULTIES, commandArmy, pickArmy, pickReserves, thinksNow, type Difficulty } from '../src/ai';
import { FORMATIONS } from '../src/formation';
import { MAPS, MAP_IDS, type MapId } from '../src/battlefields';
import { NATIONS, POSES, poseOf, type BattleView, type ClientMessage, type Nation, type ServerMessage } from '../src/protocol';
import {
  LEADER_HP, PLAIN_ORDERS, TICK, areValidReserves, armyMorale, hasEnoughFlags, giveOrder, createBattle, finish, surrender, isRouting, isValidLoadout, otherSide, squareDuty, step, stormNow,
  type Battle, type Command, type Events, type Loadout, type Side,
} from '../src/sim';
import { FORECASTS, forecastWeather, type Forecast } from '../src/weather';

const PATIENCE = 90; // seconds to wait for a slow computer to load
const QUIET: Events = { shots: [], deaths: [], clashes: [], flags: [], marks: [], kills: [], parries: [], crews: [], blasts: [] };

interface Player {
  socket: WebSocket | null; // null for the computer
  side: Side;
  nation: Nation; // his from the moment he picks it, so nobody else can
  choice: { nation: Nation; loadout: Loadout; reserves: Loadout } | null; // null until ready
  introduced: Set<number>; // men this player has been told about
}

export class Room {
  private players: Player[] = [];
  private battle: Battle | null = null;
  private timer: NodeJS.Timeout | undefined;
  private loading = new Set<Player>(); // who the battle still waits for
  private ticks = 0;
  private map: MapId = 'forest';
  private forecast: Forecast = 'surprise';
  private night = false;
  private testing = false; // armies of 13 legions
  private difficulty: Difficulty = 'medium'; // of the computer, if one is playing

  get isEmpty() { return !this.players.some((p) => p.socket); }

  join(socket: WebSocket): boolean {
    if (this.players.length >= 2 || this.battle) return false;
    const side = this.players[0] ? otherSide(this.players[0].side) : 'west';
    const player: Player = { socket, side, nation: this.players[0]?.nation === 'france' ? 'britain' : 'france', choice: null, introduced: new Set() };
    this.players.push(player);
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
    if (this.battle && !this.battle.winner) {
      const { surrender: given } = this.battle; // an army that has already surrendered stays beaten
      finish(this.battle, otherSide(given?.side ?? leaver.side), given?.reason ?? 'The enemy commander left the field.');
      this.endBattle(QUIET);
    } else if (!this.battle) {
      this.sendLobby();
    }
  }

  private handle(player: Player, message: ClientMessage) {
    if (message.type === 'command') {
      if (this.battle && Array.isArray(message.ids) && isValidCommand(message.command)) {
        giveOrder(this.battle, player.side, message.ids, message.command);
      }
      return;
    }
    if (message.type === 'loaded') {
      if (this.loading.delete(player) && !this.loading.size) this.begin();
      return;
    }
    if (message.type === 'surrender') {
      if (!this.battle || this.battle.winner) return;
      surrender(this.battle, player.side, `${NATIONS[player.choice!.nation].name} has surrendered.`);
      if (this.battle.winner) this.endBattle(QUIET);
      return;
    }
    if (message.type === 'rematch') {
      if (!this.battle?.winner) return;
      this.battle = null;
      for (const p of this.players) p.choice = null;
      this.sendLobby();
      return;
    }
    if (this.battle) return;

    if (message.type === 'addComputer') {
      const opponent = this.opponentOf(player);
      if (opponent?.socket || player.choice || !DIFFICULTIES.includes(message.difficulty)) return;
      this.difficulty = message.difficulty; // choosing again changes it
      if (!opponent) this.players.push({ socket: null, side: otherSide(player.side), nation: pickEnemy(player.nation), choice: null, introduced: new Set() });
      this.sendLobby();
    } else if (message.type === 'chooseMap') {
      if (!this.mayChooseField(player) || !MAP_IDS.includes(message.map)) return;
      this.map = message.map;
      this.sendLobby();
    } else if (message.type === 'chooseNation') {
      if (player.choice || !Object.hasOwn(NATIONS, message.nation)) return;
      const opponent = this.opponentOf(player);
      if (!opponent?.socket || opponent.nation !== message.nation) player.nation = message.nation;
      this.sendLobby(); // also puts a refused pick back
    } else if (message.type === 'chooseRole') {
      const uneven = this.map === 'random' ? undefined : MAPS[this.map].uneven;
      if (!this.mayChooseField(player) || !uneven || (player.side === uneven.defender) === (message.role === 'defend')) return;
      for (const p of this.players) p.side = otherSide(p.side);
      this.sendLobby();
    } else if (message.type === 'unready') {
      player.choice = null;
      this.sendLobby();
    } else if (message.type === 'chooseWeather') {
      if (!this.mayChooseField(player) || !FORECASTS.includes(message.forecast)) return;
      this.forecast = message.forecast;
      this.sendLobby();
    } else if (message.type === 'chooseNight') {
      if (!this.mayChooseField(player)) return;
      this.night = message.night === true;
      this.sendLobby();
    } else if (message.type === 'chooseTesting') {
      if (!this.mayChooseField(player)) return;
      this.testing = message.testing === true;
      this.sendLobby();
    } else if (message.type === 'ready') {
      if (!Object.hasOwn(NATIONS, message.nation) || !isValidLoadout(message.loadout, this.testing) || !areValidReserves(message.reserves) || !hasEnoughFlags([...message.loadout, ...message.reserves])) {
        return send(player, { type: 'error', message: 'That army is not allowed.', fatal: false });
      }
      if (this.opponentOf(player)?.socket && this.opponentOf(player)!.nation === message.nation) {
        return send(player, { type: 'error', message: 'Your opponent already chose that nation.', fatal: false });
      }
      player.nation = message.nation;
      player.choice = { nation: message.nation, loadout: message.loadout, reserves: message.reserves };
      const opponent = this.opponentOf(player);
      if (opponent && !opponent.socket) {
        opponent.choice = {
          nation: pickEnemy(message.nation),
          loadout: pickArmy(this.difficulty, this.testing), reserves: pickReserves(this.difficulty),
        };
      }
      this.sendLobby();
      this.startIfReady();
    }
  }

  /** The host picks the map and the weather, until someone has chosen an army for them. */
  private mayChooseField(player: Player) { return player === this.players[0] && !this.players.some((p) => p.choice); }

  private startIfReady() {
    const west = this.players.find((p) => p.side === 'west')?.choice;
    const east = this.players.find((p) => p.side === 'east')?.choice;
    if (!west || !east) return;
    const seed = Math.floor(Math.random() * 2 ** 31), mapSeed = Math.floor(Math.random() * 2 ** 31);
    this.battle = createBattle({ west: west.loadout, east: east.loadout }, seed, this.map, { west: west.reserves, east: east.reserves }, mapSeed);
    this.battle.night = this.night;
    this.battle.weather = forecastWeather(this.forecast, Math.random);
    for (const p of this.players) p.introduced.clear();
    const nations = { west: west.nation, east: east.nation };
    for (const p of this.players) send(p, { type: 'start', side: p.side, nations, map: this.map, mapSeed, night: this.night });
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
      for (const p of this.players) if (!p.socket) commandArmy(this.battle!, p.side, this.difficulty);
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
    for (const p of this.players) if (p.socket) send(p, { type: 'state', view: viewFor(this.battle!, p, events) });
  }

  private sendLobby() {
    for (const p of this.players) {
      const opponent = this.opponentOf(p);
      send(p, {
        type: 'lobby', side: p.side, ready: p.choice !== null, nation: p.nation, taken: opponent?.socket ? opponent.nation : null,
        opponent: !opponent ? 'none' : opponent.socket ? 'human' : 'computer', opponentNation: opponent?.choice?.nation ?? null,
        difficulty: opponent && !opponent.socket ? this.difficulty : null, map: this.map, forecast: this.forecast, night: this.night, testing: this.testing, host: p === this.players[0],
      });
    }
  }

  private opponentOf(player: Player) { return this.players.find((p) => p !== player); }
}

function send(player: Player, message: ServerMessage) {
  const { socket } = player;
  if (socket && socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}

function pickEnemy(mine: Nation): Nation {
  const others = (Object.keys(NATIONS) as Nation[]).filter((n) => n !== mine);
  return others[Math.floor(Math.random() * others.length)];
}

function parse(raw: string): ClientMessage | null {
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

/** Only what this player's men can see. Hidden enemies never leave the server. */
function viewFor(battle: Battle, player: Player, events: Events): BattleView {
  const visible = battle.soldiers.filter((s) => s.side === player.side || battle.seen[player.side].has(s.id));
  const recruits = visible.filter((s) => !player.introduced.has(s.id));
  for (const s of recruits) player.introduced.add(s.id);
  const ids = new Set(visible.map((s) => s.id)), own = new Set(visible.filter((s) => s.side === player.side).map((s) => s.id));
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    recruits: recruits.map(({ id, side, type, role, regiment, banner, height }) => ({ id, side, type, role, regiment, banner, height: round(height) })),
    men: visible.map((s) => [
      s.id, round(s.x), round(s.z), round(s.heading + s.glance), POSES.indexOf(poseOf(s)), isRouting(battle, s) ? 1 : 0, s.atWill ? 1 : 0, squareDuty(s),
    ]),
    shots: events.shots.filter((shot) => ids.has(shot.from))
      .map((shot) => ({ ...shot, x: round(shot.x), z: round(shot.z), heading: round(shot.heading), reach: round(shot.reach) })),
    deaths: events.deaths.filter((id) => player.introduced.has(id)),
    kills: events.kills.filter(({ by, of }) => own.has(by) && player.introduced.has(of)).map(({ by }) => by),
    blasts: events.blasts,
    crews: visible.filter((s) => events.crews.includes(s.id)).map(({ id, side, type, role, regiment, banner, height }) => ({ id, side, type, role, regiment, banner, height })),
    parries: events.parries.filter((id) => ids.has(id)),
    clashes: events.clashes.slice(0, 6),
    flags: events.flags.filter(({ by }) => player.introduced.has(by)),
    marks: events.marks,
    countdown: battle.countdown, time: battle.time, storm: Math.round(stormNow(battle) * 100) / 100, health: Math.max(0, battle.leaders[player.side]!.hp) / LEADER_HP,
    surrendered: battle.surrender?.side ?? null, wind: round(battle.wind.bearing), truce: { left: Math.max(0, battle.truce.until - battle.time), offer: !battle.truce.offer ? null : battle.truce.offer.side === player.side ? 'yours' : 'theirs', ready: battle.time >= battle.truce.next },
    morale: armyMorale(battle, player.side),
    legions: [...battle.regiments.values()].filter((r) => r.side === player.side && r.type !== 'general').map((r) => [r.id, Math.round(Math.max(0, r.morale))]), reserves: battle.reserves[player.side].length, casualties: { yours: battle.casualties[player.side], theirs: battle.winner ? battle.casualties[otherSide(player.side)] : null }, winner: battle.winner, reason: battle.reason,
  };
}

function isValidCommand(value: unknown): value is Command {
  if (typeof value !== 'object' || value === null) return false;
  const c = value as Command;
  if (c.kind === 'move' || c.kind === 'bombard') return Number.isFinite(c.x) && Number.isFinite(c.z);
  if (c.kind === 'attack') return Number.isInteger(c.regiment);
  if (c.kind === 'crew') return Number.isInteger(c.gun);
  if (c.kind === 'form') return FORMATIONS.includes(c.formation);
  if (c.kind === 'atWill') return typeof c.on === 'boolean';
  return (PLAIN_ORDERS as readonly string[]).includes(c.kind);
}
