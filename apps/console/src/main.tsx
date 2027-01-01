import * as React from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import './styles.css'
import { SharedDesignProvider } from '@kasitek-labs/ui/design-provider'
import { consoleConfig } from './config'

function ConsoleRoot({ children }: { children: React.ReactNode }) {
  return (
    <SharedDesignProvider theme="dark" className="console-root">
      {children}
    </SharedDesignProvider>
  )
}

async function start() {
  const container = document.getElementById('root')
  if (!container) throw new Error('Missing root element')
  const root = createRoot(container)
  if (import.meta.hot) {
    import.meta.hot.dispose(() => root.unmount())
  }

  if (import.meta.env.MODE === 'demo') {
    const { DemoApp } = await import('./demo/DemoApp')
    root.render(
      <React.StrictMode>
        <ConsoleRoot>
          <DemoApp config={consoleConfig} />
        </ConsoleRoot>
      </React.StrictMode>,
    )
    return
  }

  const { App } = await import('./App')
  root.render(
    <React.StrictMode>
      <ConsoleRoot>
        <App config={consoleConfig} />
      </ConsoleRoot>
    </React.StrictMode>,
  )
}

void start()
