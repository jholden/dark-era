// Generals write to each other: to offer a draw, or to surrender. The enemy's letters come folded and sealed. He who agrees signs below, and he who doesn't sends the letter back in two pieces.
import { NAME_LENGTH, NATIONS, type Nation } from './protocol';

export interface Writer { name: string; nation: Nation } // `name` is '' if he gave none
type About = 'draw' | 'surrender' | 'farewell';
interface Choice { label: string; key?: string; quiet?: boolean; act: () => void }
interface Message { about: About; from: Writer; to: Writer; time: string; comes: 'sealed' | 'open' | 'unsigned'; choices?: Choice[]; note?: string; which: number; where: string } // `which` text it is, the same for both generals, and `where` the men fell

const TEXTS: Record<About, ((where: string) => string)[]> = {
  draw: [
    (where) => `Enough brave men lie ${where} already, and neither of us has won. Let us call it a draw, and take the rest of them home.`,
    (where) => `Your men have fought with honor, and so have mine, but too many of them are down ${where}. I offer you a draw, with no shame to either flag.`,
    (where) => `The smoke is so thick that neither of us can count the men who are down ${where}. I doubt that either can win this day. Shall we end it as equals?`,
    (where) => `My drummers are weary, and too many of their friends lie ${where}. Let history write that we met here, and that neither would yield. I offer a draw.`,
  ],
  surrender: [
    (where) => `So many of my men are down ${where} that I will not ask the rest for more. The day is yours. I trust you to treat them well.`,
    (where) => `You have beaten me fairly. I lay down my sword before you, and ask only that we may bury the men who lie ${where} and go home.`,
    (where) => `My drums are silent, and the best of my men lie ${where}. I surrender this army to you, and with it the day.`,
  ],
  farewell: [(where) => `Too many of my men are down ${where}, and I can fight no longer. My army is yours now. Lead it better than I did, and win this day for both of us.`],
};
const CLOSINGS: Record<About, string> = { draw: 'Your honorable enemy,', surrender: 'Your defeated enemy,', farewell: 'Your friend,' };
/** What comes back with a torn letter. */
const REFUSALS: ((where: string) => string)[] = [
  () => 'My men did not march all this way to shake hands. We fight on.',
  (where) => `The men who lie ${where} would never forgive me. My answer is no.`,
  () => 'I return your letter in two pieces. The rest of my answer comes with bayonets.',
  () => 'Keep some paper dry, General. You will need it to write your surrender.',
];
const STAYS = { agreed: 4500, torn: 9000 }; // milliseconds that an answered letter can still be read
/** An uneven line down the middle of a letter, in percent of its size. */
function tearLine(): [number, number][] {
  let x = 47 + Math.random() * 8;
  return Array.from({ length: 34 }, (_, i) => { x = Math.max(41, Math.min(60, x + (Math.random() - 0.5) * 3.4)); return [x + (i % 2 ? 0.5 : -0.5), (i / 33) * 100]; });
}
const outline = (points: [number, number][]) => `polygon(${points.map(([x, y]) => `${x.toFixed(2)}% ${y.toFixed(2)}%`).join(', ')})`;
const signed = ({ name, nation }: Writer) => name || `General of ${NATIONS[nation].name}`;
const waxOf = ({ nation }: Writer) => { const seal = part('span', 'seal', NATIONS[nation].name[0]); seal.style.setProperty('--wax', NATIONS[nation].color); return seal; };
const dated = (time: string) => `On the field of battle, ${time}`;
const titled = ({ name, nation }: Writer) => name || `the General of ${NATIONS[nation].name}`;
const part = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, textContent = '') => Object.assign(document.createElement(tag), { className, textContent });

export class Letter {
  private sheet: HTMLElement | null = null;
  private leaves: ReturnType<typeof setTimeout> | undefined;
  private inside: HTMLElement | null = null; // what a folded letter says
  private last: Message | null = null; // the letter that was on the desk, which may have to come back
  about: About | null = null;

  constructor(private readonly desk: HTMLElement) {}

  get isFolded() { return this.inside !== null; }
  /** Puts a letter on the desk, in place of any other. */
  open(message: Message) {
    this.clear();
    this.last = message;
    this.about = message.about;
    this.sheet = this.write(message);
    if (message.comes === 'sealed') {
      const folded = part('button', 'folded');
      folded.append(part('span', 'address', titled(message.to)), waxOf(message.from), part('small', '', 'Break the seal'));
      folded.onclick = () => this.unfold();
      this.inside = this.sheet;
      this.sheet = folded;
    }
    this.desk.append(this.sheet);
  }
  /** Takes out the last letter again, which he had put away. */
  reopen() { if (this.last) this.open({ ...this.last, comes: 'open' }); }
  private write({ about, from, to, time, comes, choices = [], note, which, where }: Message): HTMLElement {
    const texts = TEXTS[about];
    const sheet = part('article', `letter ${comes}`);
    sheet.classList.toggle('cramped', Math.max(from.name.length, to.name.length) > NAME_LENGTH); // two generals
    sheet.append(part('small', 'date', dated(time)), part('p', 'greeting', `To ${titled(to)},`), part('p', '', texts[which % texts.length](where)), part('p', 'farewell', CLOSINGS[about]), part('p', 'signature', signed(from)), waxOf(from));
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
    return sheet;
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
  arrive(time: string) {
    if (this.last) this.last = { ...this.last, time, comes: 'open', choices: [] };
    this.sheet?.querySelector('.date')?.replaceChildren(dated(time));
  }
  /** Your name and your seal go under a letter you have written. */
  sign() {
    this.sheet?.classList.replace('unsigned', 'signed');
    this.settle();
  }
  /** He who agrees puts his name and his seal below the other's. */
  agree(by: Writer) {
    if (!this.last) return;
    if (!this.sheet || this.inside) this.reopen();
    const { sheet } = this;
    if (!sheet || sheet.querySelector('.countersign')) return;
    this.settle();
    const below = part('div', 'countersign');
    below.append(part('small', '', 'Agreed,'), part('span', '', signed(by)), waxOf(by));
    sheet.append(below);
    this.leave(STAYS.agreed);
  }
  /** Tears the letter down the middle. Its two halves lie there with a note from the man who did it. */
  tear(by: Writer, which: number) {
    if (!this.last) return;
    if (!this.sheet || this.inside) this.reopen();
    const { sheet, last } = this;
    if (!sheet) return;
    this.settle();
    const torn = part('div', 'torn'), line = tearLine(), high = sheet.offsetHeight;
    torn.style.height = `${high}px`;
    for (const side of ['left', 'right'] as const) {
      const edge = side === 'left' ? 0 : 100, out = side === 'left' ? 1 : -1, piece = part('div', `piece ${side}`), fringe = part('div', 'fringe'), half = part('div', 'half'), copy = sheet.cloneNode(true) as HTMLElement;
      copy.classList.remove('signed', 'unsigned');
      copy.classList.add('still');
      half.style.clipPath = outline([[edge, -1], ...line, [edge, 101]]);
      fringe.style.clipPath = outline([[50, 1], ...line.map(([x, y], i): [number, number] => [x + out * (0.5 + ((i * 7) % 5) * 0.28), Math.max(1, Math.min(99, y))]), [50 - out * 6, 99], [50 - out * 6, 1]]); // the pale inside of the paper shows along the tear
      half.append(copy);
      piece.append(fringe, half);
      torn.append(piece);
    }
    for (let i = 0; i < 16; i++) { // scraps flutter down
      const scrap = part('i', 'scrap'), [x, y] = line[Math.floor(Math.random() * line.length)], wide = 5 + Math.random() * 9;
      scrap.style.cssText = `left: ${x}%; top: ${y}%; width: ${wide}px; height: ${wide * (0.5 + Math.random() * 0.7)}px; clip-path: ${outline([[0, 20 + Math.random() * 30], [35 + Math.random() * 30, 0], [100, 30 + Math.random() * 30], [60 + Math.random() * 30, 100], [15 + Math.random() * 20, 80]])}; --away: ${(Math.random() - 0.5) * 190}px; --down: ${120 + Math.random() * 220}px; --spin: ${(Math.random() - 0.5) * 1300}deg; animation-delay: ${0.1 + (y / 100) * 0.4 + Math.random() * 0.1}s; animation-duration: ${1.3 + Math.random() * 1.3}s`;
      torn.append(scrap);
    }
    const reply = part('div', 'reply');
    reply.append(part('p', '', REFUSALS[which % REFUSALS.length](last.where)), part('span', 'signature', signed(by)), waxOf(by));
    torn.append(reply);
    torn.onclick = () => this.putAway();
    sheet.replaceWith(torn);
    this.sheet = torn;
    this.leave(STAYS.torn);
  }
  /** It stays on the desk for so many milliseconds more. */
  leave(stays: number) {
    clearTimeout(this.leaves);
    this.leaves = setTimeout(() => this.putAway(), stays);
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
