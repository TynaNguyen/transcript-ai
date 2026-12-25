import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('electronCompact', {
  setPinned: (pinned: boolean) => ipcRenderer.send('set-compact-pinned', pinned),
  openReport: (sessionId: string, reportId: string) =>
    ipcRenderer.send('compact-open-report', { sessionId, reportId }),
  openMainApp: () => ipcRenderer.send('open-main-app'),
})

contextBridge.exposeInMainWorld('relayDesktop', {
  platform: process.platform,
  /** This computer can record the sound it plays (decided in main.ts) */
  systemAudio: process.argv.includes('--relay-system-audio'),
})
