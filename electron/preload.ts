// The only things a page may ask of the app: how the update is going, to install it, and to remember the player's name and settings.
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('updates', {
  watch: (show: (state: unknown) => void) => {
    ipcRenderer.on('update', (_event, state) => show(state));
    ipcRenderer.send('update-watch');
  },
  act: () => ipcRenderer.send('update-act'),
});
contextBridge.exposeInMainWorld('saved', {
  read: (): string | null => ipcRenderer.sendSync('saved-read'),
  write: (text: string) => ipcRenderer.send('saved-write', text),
});
