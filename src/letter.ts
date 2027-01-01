// Generals write to each other: to offer a truce, or to surrender. The enemy's letters come folded and sealed, and the answer is stamped across them.
import { NAME_LENGTH, NATIONS, type Nation } from './protocol';

export interface Writer { name: string; nation: Nation } // `name` is '' if he gave none
type About = 'truce' | 'surrender' | 'farewell';
interface Choice { label: string; key?: string; quiet?: boolean; act: () => void }
interface Message { about: About; from: Writer; to: Writer; time: string; comes: 'sealed' | 'open' | 'unsigned'; choices?: Choice[]; note?: string; which: number; where: string } // `which` text it is, the same for both generals, and `where` the men fell

const TEXTS: Record<About, ((where: string) => string)[]> = {
  truce: [
    (where) => `Enough brave men lie ${where} already. Let our guns fall silent for half a minute, so that both armies may catch their breath.`,
    (where) => `Your men have fought with honor, and so have mine, but too many of them are down ${where}. I propose that we hold our fire for half a minute and see to our ranks.`,
    (where) => `The smoke is so thick that neither of us can count the men who are down ${where}. Grant me half a minute of peace, and I will grant you the same.`,
    (where) => `My drummers are weary, and too many of their friends lie ${where}. Shall we rest our arms for half a minute, as gentlemen?`,
  ],
  surrender: [
    (where) => `So many of my men are down ${where} that I will not ask the rest for more. The day is yours. I trust you to treat them well.`,
    (where) => `You have beaten me fairly. I lay down my sword before you, and ask only that we may bury the men who lie ${where} and go home.`,
    (where) => `My drums are silent, and the best of my men lie ${where}. I surrender this army to you, and with it the day.`,
  ],
  farewell: [(where) => `Too many of my men are down ${where}, and I can fight no longer. My army is yours now. Lead it better than I did, and win this day for both of us.`],
};
const CLOSINGS: Record<About, string> = { truce: 'Your honorable enemy,', surrender: 'Your defeated enemy,', farewell: 'Your friend,' };
const STAYS = 2800; // milliseconds that an answered letter can still be read
const dated = (time: string) => `On the field of battle, ${time}`;
const titled = ({ name, nation }: Writer) => name || `the General of ${NATIONS[nation].name}`;
const part = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, textContent = '') => Object.assign(document.createElement(tag), { className, textContent });

export class Letter {
  private sheet: HTMLElement | null = null;
  private leaves: ReturnType<typeof setTimeout> | undefined;
  private inside: HTMLElement | null = null; // what a folded letter says
  about: About | null = null;

  constructor(private readonly desk: HTMLElement) {}

  get isFolded() { return this.inside !== null; }
  /** Puts a letter on the desk, in place of any other. */
  open({ about, from, to, time, comes, choices = [], note, which, where }: Message) {
    this.clear();
    this.about = about;
    const texts = TEXTS[about];
    const sheet = part('article', `letter ${comes}`), seal = part('span', 'seal', NATIONS[from.nation].name[0]);
    seal.style.setProperty('--wax', NATIONS[from.nation].color);
    sheet.classList.toggle('cramped', Math.max(from.name.length, to.name.length) > NAME_LENGTH); // two generals
    sheet.append(part('small', 'date', dated(time)), part('p', 'greeting', `To ${titled(to)},`), part('p', '', texts[which % texts.length](where)), part('p', 'farewell', CLOSINGS[about]), part('p', 'signature', from.name || `General of ${NATIONS[from.nation].name}`), seal);
    if (note) sheet.append(part('p', 'waiting', note));
    if (choices.length) {
      const row = part('div', 'answers');
      for (const { label, key, quiet, act } of choices) {
        const button = part('button', quiet ? 'quiet' : '', key ? `${label} ` : label);
        if (key) button.append(part('kbd', '', key));
        button.onclick = act;
        row.append(button);
      }
      sheet.append(row);
    }
    this.sheet = sheet;
    if (comes === 'sealed') {
      const folded = part('button', 'folded');
      folded.append(part('span', 'address', titled(to)), seal.cloneNode(true), part('small', '', 'Break the seal'));
      folded.onclick = () => this.unfold();
      this.sheet = folded;
      this.inside = sheet;
    }
    this.desk.append(this.sheet);
  }
  /** Breaks the seal. */
  unfold() {
    const { sheet: folded, inside } = this;
    if (!folded || !inside) return;
    this.inside = null;
    this.sheet = inside;
    folded.classList.add('broken');
    setTimeout(() => { if (this.sheet === inside) folded.replaceWith(inside); else folded.remove(); }, 380);
  }
  /** The letter you signed has arrived, and bears that time on both sides. */
  arrive(time: string) { this.sheet?.querySelector('.date')?.replaceChildren(dated(time)); }
  /** Your name and your seal go under a letter you have written. */
  sign() {
    this.sheet?.classList.replace('unsigned', 'signed');
    this.settle();
  }
  /** Stamps the answer on it, and puts it away soon after. */
  stamp(agreed: boolean) {
    const { sheet } = this;
    if (!sheet || sheet.querySelector('.stamp')) return;
    this.inside = null; // too late to open it
    this.settle();
    sheet.append(part('strong', `stamp ${agreed ? 'agreed' : 'refused'}`, agreed ? 'Accepted' : 'Refused'));
    this.leaves = setTimeout(() => this.putAway(), STAYS);
  }
  putAway() {
    this.sheet?.classList.add('gone');
    clearTimeout(this.leaves);
    this.leaves = setTimeout(() => this.clear(), 600);
  }
  clear() {
    clearTimeout(this.leaves);
    this.desk.replaceChildren();
    this.sheet = this.inside = this.about = null;
  }
  /** There is nothing left to choose. The buttons keep their place, so nothing moves. */
  private settle() {
    const row = this.sheet?.querySelector<HTMLElement>('.answers, .waiting');
    if (row) row.style.visibility = 'hidden';
  }
}
