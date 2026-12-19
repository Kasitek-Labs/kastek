import * as React from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import './styles.css'
import { consoleConfig } from './config'

async function start() {
  const container = document.getElementById('root')
  if (!container) throw new Error('Missing root element')
  const root = createRoot(container)

  if (import.meta.env.MODE === 'demo') {
    const { DemoApp } = await import('./demo/DemoApp')
    root.render(
      <React.StrictMode>
        <DemoApp config={consoleConfig} />
      </React.StrictMode>,
    )
    return
  }

  const { App } = await import('./App')
  root.render(
    <React.StrictMode>
      <App config={consoleConfig} />
    </React.StrictMode>,
  )
}

void start()
