// The update button on the menu. Only the installed app has one, not `npm start` or a browser.
export type UpdateState =
  | { version: string; step: 'checking' }
  | { version: string; step: 'latest' }
  | { version: string; step: 'failed' }
  | { version: string; step: 'downloading'; percent: number }
  | { version: string; step: 'ready'; next: string } // it can install itself
  | { version: string; step: 'download'; next: string }; // the player has to
interface Updates { watch(show: (state: UpdateState) => void): void; act(): void }

export function showUpdates(button: HTMLButtonElement) {
  const { updates } = window as { updates?: Updates };
  if (!updates) return;
  button.onclick = () => updates.act();
  updates.watch((state) => {
    button.hidden = false;
    button.disabled = state.step === 'checking' || state.step === 'downloading';
    button.textContent = state.step === 'checking' ? 'Checking for updates…' : state.step === 'latest' ? `Up to date (${state.version})` : state.step === 'failed' ? "Couldn't check for updates"
      : state.step === 'downloading' ? `Downloading update: ${state.percent}%` : state.step === 'ready' ? `Restart to update to ${state.next}` : `Download ${state.next}`;
  });
}
