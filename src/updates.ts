// The update button on the menu. Only the installed app has one, not `npm start` or a browser.
export type UpdateState =
  | { version: string; step: 'checking' }
  | { version: string; step: 'latest' }
  | { version: string; step: 'failed'; why: string; byHand: boolean } // `byHand`: trying again didn't help, so the player downloads it himself
  | { version: string; step: 'downloading'; percent: number }
  | { version: string; step: 'unpacking' }
  | { version: string; step: 'ready'; next: string };
interface Updates { watch(show: (state: UpdateState) => void): void; act(): void }

export function showUpdates(button: HTMLButtonElement) {
  const { updates } = window as { updates?: Updates };
  if (!updates) return;
  button.onclick = () => updates.act();
  updates.watch((state) => {
    button.hidden = false;
    button.disabled = state.step === 'checking' || state.step === 'downloading' || state.step === 'unpacking';
    button.title = state.step === 'failed' ? state.why : '';
    button.textContent = state.step === 'checking' ? 'Checking for updates…' : state.step === 'latest' ? `Up to date (${state.version})` : state.step === 'failed' ? (state.byHand ? "Couldn't update. Download it" : "Couldn't update. Try again")
      : state.step === 'downloading' ? `Downloading update: ${state.percent}%` : state.step === 'unpacking' ? 'Unpacking, about a minute…' : `Restart to update to ${state.next}`;
  });
}
