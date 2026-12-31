// What the game remembers between visits. The app keeps it in a file, because its page's address, and with it localStorage, changes from one network to another.
interface Keeper { read(): string | null; write(text: string): void }
const keeper = (window as { saved?: Keeper }).saved;

export function readSaved(): object {
  try { return JSON.parse(keeper?.read() ?? localStorage.getItem('settings') ?? '{}') ?? {}; } catch { return {}; } // start with the defaults
}
export function save(settings: object) {
  const text = JSON.stringify(settings);
  try { if (keeper) keeper.write(text); else localStorage.setItem('settings', text); } catch { /* it lasts until the game closes */ }
}
