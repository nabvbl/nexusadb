import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui/Button'

interface Props {
  children: ReactNode
}

interface State {
  hasError: boolean
  message: string
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('UI ErrorBoundary caught:', error, info)
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-screen w-screen flex-col items-center justify-center bg-workspace-bg p-6 text-center text-slate-800">
          <AlertTriangle className="mb-3 h-10 w-10 text-rose-500" />
          <h2 className="text-base font-semibold">Unexpected Interface Error</h2>
          <p className="mt-1 max-w-md font-mono text-xs text-slate-500">{this.state.message}</p>
          <Button
            className="mt-4"
            variant="primary"
            onClick={() => this.setState({ hasError: false, message: '' })}
          >
            Recover View
          </Button>
        </div>
      )
    }
    return this.props.children
  }
}
