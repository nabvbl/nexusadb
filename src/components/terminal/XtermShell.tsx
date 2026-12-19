import { useEffect, useRef, useState } from 'react'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import { Play, RotateCcw, Square, Trash2 } from 'lucide-react'
import { IPC_CHANNELS } from '@shared/types'
import { ipcInvoke, ipcSubscribe } from '@/lib/ipc'
import { useDeviceStore } from '@/store/useDeviceStore'
import { Button } from '@/components/ui/Button'

interface XtermShellProps {
  deviceId: string | null
  isReady: boolean
}

export function XtermShell({ deviceId, isReady }: XtermShellProps) {
  const pushToast = useDeviceStore((s) => s.pushToast)
  const containerRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const generationRef = useRef(0)
  const sessionIdRef = useRef<string | null>(null)
  const [connected, setConnected] = useState(false)

  useEffect(() => {
    if (!containerRef.current) return
    const term = new Terminal({
      cursorBlink: true,
      fontSize: 12,
      fontFamily: "'JetBrains Mono', 'Cascadia Code', Consolas, monospace",
      theme: {
        background: '#050507',
        foreground: '#e4e4e7',
        cursor: '#06b6d4',
        selectionBackground: '#0e7490'
      }
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(containerRef.current)
    fit.fit()

    termRef.current = term
    fitRef.current = fit

    const onResize = () => fit.fit()
    window.addEventListener('resize', onResize)

    const disposable = term.onData((data) => {
      if (sessionIdRef.current) {
        void ipcInvoke(IPC_CHANNELS.SHELL_WRITE, {
          sessionId: sessionIdRef.current,
          data
        })
      }
    })

    const unsubData = ipcSubscribe<{ sessionId: string; data: string }>(
      IPC_CHANNELS.SHELL_DATA,
      (payload) => {
        if (payload.sessionId === sessionIdRef.current) {
          term.write(payload.data)
        }
      }
    )

    const unsubExit = ipcSubscribe<{ sessionId: string }>(IPC_CHANNELS.SHELL_EXIT, (payload) => {
      if (payload.sessionId === sessionIdRef.current) {
        sessionIdRef.current = null
        setConnected(false)
        term.writeln('\r\n\x1b[33m[Shell session closed]\x1b[0m')
      }
    })

    return () => {
      generationRef.current++
      window.removeEventListener('resize', onResize)
      disposable.dispose()
      unsubData()
      unsubExit()
      if (sessionIdRef.current) {
        void ipcInvoke(IPC_CHANNELS.SHELL_STOP, sessionIdRef.current)
        sessionIdRef.current = null
      }
      term.dispose()
    }
  }, [])

  const startSession = async () => {
    if (!deviceId || !isReady) return
    const request = ++generationRef.current
    if (sessionIdRef.current) {
      await ipcInvoke(IPC_CHANNELS.SHELL_STOP, sessionIdRef.current)
      sessionIdRef.current = null
    }
    try {
      const res = await ipcInvoke<{ sessionId: string }>(IPC_CHANNELS.SHELL_START, deviceId)
      if (request !== generationRef.current) { await ipcInvoke(IPC_CHANNELS.SHELL_STOP, res.sessionId); return }
      sessionIdRef.current = res.sessionId
      setConnected(true)
      termRef.current?.clear()
      termRef.current?.writeln(`\x1b[36mConnected to ${deviceId} shell\x1b[0m`)
      termRef.current?.focus()
      fitRef.current?.fit()
    } catch (err) {
      pushToast({
        title: 'Shell Start Failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    }
  }

  const stopSession = async () => {
    if (!sessionIdRef.current) return
    await ipcInvoke(IPC_CHANNELS.SHELL_STOP, sessionIdRef.current)
    sessionIdRef.current = null
    setConnected(false)
  }

  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex items-center justify-between">
        <div className="text-xs text-zinc-400">
          {connected ? (
            <span className="text-emerald-400">Interactive ADB shell active</span>
          ) : (
            <span>Shell disconnected</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {!connected ? (
            <Button size="xs" variant="primary" disabled={!isReady} onClick={() => void startSession()}>
              <Play className="h-3 w-3" />
              Connect Shell
            </Button>
          ) : (
            <>
              <Button size="xs" variant="outline" onClick={() => void startSession()}>
                <RotateCcw className="h-3 w-3" />
                Reconnect
              </Button>
              <Button size="xs" variant="danger" onClick={() => void stopSession()}>
                <Square className="h-3 w-3 fill-current" />
                Disconnect
              </Button>
            </>
          )}
          <Button size="xs" variant="ghost" onClick={() => termRef.current?.clear()}>
            <Trash2 className="h-3 w-3" />
            Clear
          </Button>
        </div>
      </div>

      <div
        ref={containerRef}
        className="min-h-0 flex-1 overflow-hidden rounded-md border border-[#1e252b] bg-[#050507] p-2"
      />
    </div>
  )
}
