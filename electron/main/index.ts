import { join } from 'node:path'
import { app, BrowserWindow, dialog, Menu, session } from 'electron'
import { IPC_CHANNELS } from '../../src/shared/types'
import { initializeConnectionDiagnostics } from './adb/diagnostics'
import { startDeviceTracker, stopDeviceTracker } from './adb/client'
import { cancelAllTransfers } from './adb/files'
import { stopLogcat } from './adb/logcat'
import { stopAllShellSessions } from './adb/shellSession'
import { closeDatabase, initDatabase } from './db'
import { broadcastToWindows, registerIpcHandlers } from './ipc/registerHandlers'
import { sessions } from './sessions/manager'
import { stopAllScrcpy } from './scrcpy/launcher'

import { isTrustedRendererUrl, rendererUrl } from './ipc/trust'

let mainWindow: BrowserWindow | null = null

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1100,
    minHeight: 720,
    backgroundColor: '#101114',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#151619', symbolColor: '#e9ebee', height: 48 },
    title: 'NexusADB',
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  })

  win.once('ready-to-show', () => {
    win.show()
  })

  // Block unexpected popup windows & external navigation
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event, targetUrl) => {
    if (isTrustedRendererUrl(targetUrl, rendererUrl())) return
    event.preventDefault()
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return win
}

if (!app.requestSingleInstanceLock()) app.quit()
app.on('second-instance', () => {
  if (mainWindow?.isMinimized()) mainWindow.restore()
  mainWindow?.focus()
})

app.whenReady().then(() => {
  Menu.setApplicationMenu(null)
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const isDev = Boolean(process.env['ELECTRON_RENDERER_URL'])
    const csp = isDev
      ? "default-src 'self' 'unsafe-inline' 'unsafe-eval' ws: http://localhost:*; img-src 'self' data: blob:; font-src 'self' data:;"
      : "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:;"

    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [csp]
      }
    })
  })

  try {
    initDatabase(app.getPath('userData'))
  } catch (error) {
    dialog.showErrorBox('NexusADB database unavailable', 'The local database could not be opened. Existing data is preserved. ' + String(error))
    app.quit()
    return
  }
  initializeConnectionDiagnostics(app.getPath('userData'))
  registerIpcHandlers()
  mainWindow = createMainWindow()

  void startDeviceTracker((devices, serverRunning) => {
    sessions.reconcile()
    broadcastToWindows(IPC_CHANNELS.DEVICES_CHANGED, { devices, serverRunning })
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  sessions.stopAll()
  stopAllScrcpy()
  stopLogcat()
  stopAllShellSessions()
  cancelAllTransfers()
  stopDeviceTracker()
  closeDatabase()
  mainWindow = null
})
