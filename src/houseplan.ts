// A plan of a house with your men in it: every window on every floor. Pick a man, then the window he should keep.
import type { Figure } from './army';
import type { Building } from './battlefields';
import type { Ground } from './map';

interface Hands { pick(men: Figure[]): void; post(man: Figure, window: number): void; leave(men: Figure[], house: Building): void; name(man: Figure): string }
const FLOORS = ['Ground floor', 'Upstairs'];

export class HousePlan {
  private house: number | null = null;
  private drawn = '';
  constructor(private readonly card: HTMLElement, private readonly hands: Hands) {}

  get isOpen() { return this.house !== null; }
  open(house: number | null) { this.house = house; this.drawn = ''; if (house === null) this.card.hidden = true; }

  /** Shows who is where. It closes by itself when nobody is left inside, or when others are picked. */
  show(ground: Ground, mine: Figure[], selected: Set<number>) {
    if (this.house === null) return;
    const house = ground.buildings[this.house], men = mine.filter((f) => f.floor !== null && ground.houseNear(f, 0) === this.house), picked = men.filter((f) => selected.has(f.recruit.id));
    if (!men.length || (selected.size && !picked.length)) return this.open(null);
    const posts = ground.postsIn(house), at = posts.map((post) => men.find((f) => f.floor === post.floor && !f.unseen && Math.hypot(f.x - post.x, f.z - post.z) < 0.6)), waiting = men.filter((f) => !at.includes(f)), one = picked.length === 1 ? picked[0] : null;
    const now = JSON.stringify([at.map((f) => f?.recruit.id), waiting.map((f) => f.recruit.id), picked.map((f) => f.recruit.id)]);
    this.card.hidden = false;
    if (now === this.drawn) return; // a button that is being pressed stays the same one
    this.drawn = now;
    const element = (tag: string, className: string, text = '') => Object.assign(document.createElement(tag), { className, textContent: text });
    const button = (text: string, className: string, act: () => void, title = '') => { const b = Object.assign(element('button', className, text), { type: 'button', title }) as HTMLButtonElement; b.onclick = act; return b; };
    const face = (man: Figure, act: () => void) => button('', `man${picked.includes(man) && picked.length < men.length ? ' picked' : ''}`, act, this.hands.name(man));
    const openings = ground.openingsOf(house).filter(({ floor }) => floor < 2), floors = [1, 0].filter((floor) => openings.some((o) => o.floor === floor)).map((floor) => {
      const plan = element('div', 'plan');
      openings.forEach(({ wall, along, floor: on }, i) => {
        if (on !== floor) return;
        const man = at[i], share = 50 + (along / (wall < 2 ? house.halfWidth : house.halfDepth)) * 42, place = man && man !== one && !one ? face(man, () => this.hands.pick([man])) : button('', man ? `man${man === one ? ' picked' : ''}` : 'free', () => {
          if (man === one && man) this.hands.pick(men); else if (one) this.hands.post(one, i); else if (man) this.hands.pick([man]);
        }, one ? (man === one ? 'Pick everyone again' : 'Send him to this window') : man ? this.hands.name(man) : 'A free window. Pick a man first');
        place.style.cssText = wall === 0 ? `left:${share}%;top:100%` : wall === 1 ? `left:${share}%;top:0` : `left:${wall === 2 ? 100 : 0}%;top:${share}%`;
        plan.append(place);
      });
      if (!floor) plan.append(element('i', 'door'));
      const box = element('div', 'floor');
      box.append(element('small', '', FLOORS[floor]), plan);
      return box;
    });
    const inside = element('p', 'waiting');
    for (const man of waiting) inside.append(face(man, () => this.hands.pick([man])));
    const actions = element('div', 'actions');
    actions.append(button('Pick all', 'quiet', () => this.hands.pick(men)), button(one ? 'Send him out' : 'Everyone out', '', () => this.hands.leave(one ? [one] : men, house)));
    this.card.replaceChildren(element('h3', '', `${men.length} in the house`), ...floors, ...(waiting.length ? [element('small', '', 'Away from the windows, loading')] : []), inside, element('p', 'hint', one ? `${this.hands.name(one)}: click a window for him` : 'Click a man, then a window for him'), actions);
  }
}
