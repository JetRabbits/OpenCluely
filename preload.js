const { contextBridge, ipcRenderer } = require('electron')

const workspaceRelayMarker = '__opencluelyWorkspaceRelay';
const isSubFrame = process.isMainFrame === false;

function onIpc(channel, callback) {
  if (!isSubFrame) {
    ipcRenderer.on(channel, callback);
    return () => ipcRenderer.removeListener(channel, callback);
  }

  const listener = (event) => {
    const message = event.data;
    if (event.source !== window.parent ||
        !message ||
        message[workspaceRelayMarker] !== true ||
        message.channel !== channel) {
      return;
    }
    callback({ sender: null }, ...(Array.isArray(message.args) ? message.args : []));
  };
  window.addEventListener('message', listener);
  return () => window.removeEventListener('message', listener);
}

// Expose protected methods that allow the renderer process to use
// the ipcRenderer without exposing the entire object
contextBridge.exposeInMainWorld('electronAPI', {
  // Screenshot and OCR
  takeScreenshot: () => ipcRenderer.invoke('take-screenshot'),
  
  // Speech recognition
  startSpeechRecognition: () => ipcRenderer.invoke('start-speech-recognition'),
  stopSpeechRecognition: () => ipcRenderer.invoke('stop-speech-recognition'),
  sendAudioChunk: (buffer) => ipcRenderer.send('audio-chunk', { buffer }),
  getSpeechAvailability: () => ipcRenderer.invoke('get-speech-availability'),
  ensureMicrophoneAccess: () => ipcRenderer.invoke('ensure-microphone-access'),
  
  // Window management
  showAllWindows: () => ipcRenderer.invoke('show-all-windows'),
  hideAllWindows: () => ipcRenderer.invoke('hide-all-windows'),
  enableWindowInteraction: () => ipcRenderer.invoke('enable-window-interaction'),
  disableWindowInteraction: () => ipcRenderer.invoke('disable-window-interaction'),
  switchToChat: () => ipcRenderer.invoke('switch-to-chat'),
  switchToSkills: () => ipcRenderer.invoke('switch-to-skills'),
  resizeWindow: (width, height) => ipcRenderer.invoke('resize-window', { width, height }),
  moveWindow: (deltaX, deltaY) => ipcRenderer.invoke('move-window', { deltaX, deltaY }),
  getWindowStats: () => ipcRenderer.invoke('get-window-stats'),
  
  // Session memory
  getSessionHistory: () => ipcRenderer.invoke('get-session-history'),
  getLLMSessionHistory: () => ipcRenderer.invoke('get-llm-session-history'),
  clearSessionMemory: () => ipcRenderer.invoke('clear-session-memory'),
  formatSessionHistory: () => ipcRenderer.invoke('format-session-history'),
  sendChatMessage: (text) => ipcRenderer.invoke('send-chat-message', text),
  requestAnswerFromTranscription: () => ipcRenderer.invoke('request-answer-from-transcription'),
  getSkillPrompt: (skillName) => ipcRenderer.invoke('get-skill-prompt', skillName),
  
  // Gemini LLM configuration
  setGeminiApiKey: (apiKey) => ipcRenderer.invoke('set-gemini-api-key', apiKey),
  getGeminiStatus: () => ipcRenderer.invoke('get-gemini-status'),
  testGeminiConnection: () => ipcRenderer.invoke('test-gemini-connection'),
  
  // Settings
  showSettings: () => ipcRenderer.invoke('show-settings'),
  hideSettings: () => ipcRenderer.invoke('hide-settings'),
  getSettings: () => ipcRenderer.invoke('get-settings'),
  listOpenCodeModels: () => ipcRenderer.invoke('list-opencode-models'),
  saveSettings: (settings) => ipcRenderer.invoke('save-settings', settings),
  previewLLMResponseOpacity: (percent) => ipcRenderer.invoke('preview-llm-response-opacity', percent),

  // First-run onboarding
  getFirstRunStatus: () => ipcRenderer.invoke('get-first-run-status'),
  completeFirstRun: () => ipcRenderer.invoke('complete-first-run'),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  closeOnboarding: () => ipcRenderer.invoke('close-onboarding'),
  detectWhisper: () => ipcRenderer.invoke('detect-whisper'),
  installWhisper: () => ipcRenderer.invoke('install-whisper'),
  downloadWhisperModel: (modelName) => ipcRenderer.invoke('download-whisper-model', modelName),
  onInstallProgress: (callback) => {
    const wrapped = (_event, line) => {
      try { callback(line); } catch (e) { console.error('onInstallProgress error:', e); }
    };
    return onIpc('install-progress', wrapped);
  },
  updateAppIcon: (iconKey) => ipcRenderer.invoke('update-app-icon', iconKey),
  updateActiveSkill: (skill) => ipcRenderer.invoke('update-active-skill', skill),
  restartAppForStealth: () => ipcRenderer.invoke('restart-app-for-stealth'),
  closeWindow: () => ipcRenderer.invoke('close-window'),
  notifyMainWindowReady: () => {
    try {
      ipcRenderer.send('main-window-ready');
    } catch (error) {
      console.error('Error notifying main window ready:', error);
    }
  },
  quit: () => {
    try {
      ipcRenderer.send('quit-app');
    } catch (error) {
      console.error('Error in quit:', error);
    }
  },
  
  // LLM window specific methods
  expandLlmWindow: (contentMetrics) => ipcRenderer.invoke('expand-llm-window', contentMetrics),
  resizeLlmWindowForContent: (contentMetrics) => ipcRenderer.invoke('resize-llm-window-for-content', contentMetrics),

  // Clipboard helper for reliable copy actions
  copyToClipboard: (text) => {
    try {
      return ipcRenderer.invoke('copy-to-clipboard', String(text ?? ''));
    } catch (e) {
      console.error('copyToClipboard failed:', e);
      return false;
    }
  },
  
  // Display management
  listDisplays: () => ipcRenderer.invoke('list-displays'),
  captureArea: (options) => ipcRenderer.invoke('capture-area', options),
  
  // Event listeners
  onTranscriptionReceived: (callback) => onIpc('transcription-received', callback),
  onInterimTranscription: (callback) => onIpc('interim-transcription', callback),
  onSpeechStatus: (callback) => onIpc('speech-status', callback),
  onSpeechError: (callback) => onIpc('speech-error', callback),
  onSpeechAvailability: (callback) => onIpc('speech-availability', callback),
  onSessionEvent: (callback) => onIpc('session-event', callback),
  onSessionCleared: (callback) => onIpc('session-cleared', callback),
  onOcrCompleted: (callback) => onIpc('ocr-completed', callback),
  onOcrError: (callback) => onIpc('ocr-error', callback),
  onLlmResponse: (callback) => onIpc('llm-response', callback),
  onLlmError: (callback) => onIpc('llm-error', callback),
  onTranscriptionLlmResponse: (callback) => onIpc('transcription-llm-response', callback),
  onTranscriptionLlmResponseStart: (callback) => onIpc('transcription-llm-response-start', callback),
  onTranscriptionLlmResponseChunk: (callback) => onIpc('transcription-llm-response-chunk', callback),
  onOpenGeminiConfig: (callback) => onIpc('open-gemini-config', callback),
  onDisplayLlmResponse: (callback) => onIpc('display-llm-response', callback),
  onShowLoading: (callback) => onIpc('show-loading', callback),
  onSkillChanged: (callback) => onIpc('skill-changed', callback),
  onInteractionModeChanged: (callback) => onIpc('interaction-mode-changed', callback),
  onRecordingStarted: (callback) => onIpc('recording-started', callback),
  onRecordingStopped: (callback) => onIpc('recording-stopped', callback),
  onCodingLanguageChanged: (callback) => onIpc('coding-language-changed', callback),
  onMainWindowShown: (callback) => onIpc('main-window-shown', callback),
  
  // Generic receive method
  receive: (channel, callback) => onIpc(channel, callback),
  
  // Remove listeners
  removeAllListeners: (channel) => ipcRenderer.removeAllListeners(channel)
})

contextBridge.exposeInMainWorld('api', {
    send: (channel, data) => {
        let validChannels = [
            'close-settings',
            'quit-app',
            'save-settings',
            'toggle-recording',
            'toggle-interaction-mode',
            'update-skill',
            'window-loaded'
        ];
        if (validChannels.includes(channel)) {
            ipcRenderer.send(channel, data);
        } else {
            console.warn('Invalid IPC channel:', channel);
        }
    },
    receive: (channel, func) => {
        let validChannels = [
            'load-settings',
            'recording-state-changed',
            'interaction-mode-changed',
            'skill-updated',
            'update-skill',
            'recording-started',
            'recording-stopped'
        ];
        if (validChannels.includes(channel)) {
            onIpc(channel, (_event, ...args) => func(...args));
        }
    }
});
