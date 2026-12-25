declare global {
  interface Window {
    electronCompact?: {
      setPinned: (pinned: boolean) => void
      openReport: (sessionId: string, reportId: string) => void
      openMainApp: () => void
    }
    /** Set in the desktop app only, not in a browser */
    relayDesktop?: {
      platform: string
      systemAudio: boolean
    }
  }
}

export {}
