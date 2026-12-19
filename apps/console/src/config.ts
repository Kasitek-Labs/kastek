import { resolveConsoleConfig } from './lib/config'

const env = import.meta.env as unknown as Record<string, string | undefined>

export const consoleConfig = resolveConsoleConfig(env, import.meta.env.MODE, window.location.origin)
export const isDemoMode = consoleConfig.mode === 'demo'
