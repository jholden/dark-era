// A truce is offered in a letter, and the answer is stamped across it.
import { NAME_LENGTH, NATIONS, type Nation } from './protocol';

export interface Writer { name: string; nation: Nation } // `name` is '' if he gave none
const TEXTS = [
  'Enough brave men lie on this field already. Let our guns fall silent for half a minute, so that both armies may catch their breath.',
  'Your men have fought with honor, and so have mine. I propose that we hold our fire for half a minute and see to our ranks.',
  'The smoke is so thick that neither of us can see what we are fighting for. Grant me half a minute of peace, and I will grant you the same.',
  'My drummers are weary, and I dare say yours are too. Shall we rest our arms for half a minute, as gentlemen?',
];
const STAYS = 2800; // milliseconds that an answered letter can still be read
const titled = ({ name, nation }: Writer) => name || `the General of ${NATIONS[nation].name}`;

export class Letter {
  private sheet: HTMLElement | null = null;
  private leaves: ReturnType<typeof setTimeout> | undefined;
  private last = -1; // which text came last, so the next is another

  constructor(private readonly desk: HTMLElement, private readonly answer: (agrees: boolean) => void) {}

  /** Unfolds a letter. One from the enemy has buttons to answer it. */
  open(from: Writer, to: Writer, time: string, isYours: boolean) {
    this.clear();
    this.last = (this.last + 1 + Math.floor(Math.random() * (TEXTS.length - 1))) % TEXTS.length;
    const part = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, textContent = '') => Object.assign(document.createElement(tag), { className, textContent });
    const sheet = part('article', `letter${isYours ? ' yours' : ''}`), seal = part('span', 'seal', NATIONS[from.nation].name[0]);
    seal.style.setProperty('--wax', NATIONS[from.nation].color);
    sheet.classList.toggle('cramped', Math.max(from.name.length, to.name.length) > NAME_LENGTH); // two generals
    sheet.append(part('small', '', `On the field of battle, ${time}`), part('p', 'greeting', `To ${titled(to)},`), part('p', '', TEXTS[this.last]), part('p', 'farewell', 'Your honorable enemy,'), part('p', 'signature', from.name || `General of ${NATIONS[from.nation].name}`), seal);
    if (isYours) sheet.append(part('p', 'waiting', 'Your messenger is on his way…'));
    else {
      const row = part('div', 'answers'), key = part('kbd', '', 'Y'), accept = part('button', '', 'Accept '), refuse = part('button', 'quiet', 'Refuse');
      accept.append(key);
      accept.onclick = () => this.answer(true);
      refuse.onclick = () => this.answer(false);
      row.append(accept, refuse);
      sheet.append(row);
    }
    this.desk.append(sheet);
    this.sheet = sheet;
  }
  /** Stamps the answer on it, and puts it away soon after. */
  stamp(agreed: boolean) {
    const { sheet } = this;
    if (!sheet || sheet.querySelector('.stamp')) return;
    sheet.querySelector('.answers, .waiting')?.remove();
    sheet.append(Object.assign(document.createElement('strong'), { className: `stamp ${agreed ? 'agreed' : 'refused'}`, textContent: agreed ? 'Accepted' : 'Refused' }));
    this.leaves = setTimeout(() => { sheet.classList.add('gone'); this.leaves = setTimeout(() => this.clear(), 600); }, STAYS);
  }
  clear() {
    clearTimeout(this.leaves);
    this.sheet?.remove();
    this.sheet = null;
  }
}
