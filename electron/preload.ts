// The only things a page may ask of the app: how the update is going, and to install it.
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('updates', {
  watch: (show: (state: unknown) => void) => {
    ipcRenderer.on('update', (_event, state) => show(state));
    ipcRenderer.send('update-watch');
  },
  act: () => ipcRenderer.send('update-act'),
});
