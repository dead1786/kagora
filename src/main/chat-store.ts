import { readFileSync, writeFileSync, renameSync, unlinkSync, existsSync, mkdirSync } from 'fs'
import { join } from 'path'

export interface ChatMessage {
  id: string
  from: string
  to: string
  text: string
  time: string
}

export interface Agent {
  id: string
  name: string
  color: string
  shell?: string
  status: 'online' | 'offline'
  startupCommand?: string
  adminMode?: boolean
}

export interface KagoraSettings {
  adminName: string
  defaultShell: string
  terminalFontSize: number
  uiFontSize: number
  language: string
  theme: 'dark' | 'light'
  clearChatOnExit: boolean
}

const DEFAULT_SETTINGS: KagoraSettings = {
  adminName: 'Admin',
  defaultShell: '',
  terminalFontSize: 14,
  uiFontSize: 14,
  language: 'en',
  theme: 'dark',
  clearChatOnExit: false
}

export interface Automation {
  id: string
  name: string
  description?: string
  script: string
  target: string
  schedule: string
  method: 'chat' | 'inject'
  enabled: boolean
}

/**
 * Write JSON atomically (temp file + rename) so a crash or power loss mid-write
 * cannot leave a truncated file that load() would then silently discard.
 * Falls back to a direct write if the rename is refused (e.g. AV/indexer lock on Windows).
 */
function writeJsonAtomic(file: string, data: unknown) {
  const json = JSON.stringify(data, null, 2)
  const tmp = `${file}.${process.pid}.tmp`
  try {
    writeFileSync(tmp, json, 'utf-8')
    renameSync(tmp, file)
  } catch {
    try { unlinkSync(tmp) } catch { /* tmp may not exist */ }
    writeFileSync(file, json, 'utf-8')
  }
}

/** Read a JSON file; return fallback when missing, unparsable, or not matching the guard. */
function readJson<T>(file: string, fallback: T, guard: (v: unknown) => boolean): T {
  if (!existsSync(file)) return fallback
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf-8'))
    return guard(parsed) ? (parsed as T) : fallback
  } catch {
    return fallback
  }
}

const isArray = (v: unknown) => Array.isArray(v)
const isPlainObject = (v: unknown) => typeof v === 'object' && v !== null && !Array.isArray(v)

export class ChatStore {
  private dataDir: string
  private messages: ChatMessage[] = []
  private agents: Agent[] = []
  private settings: KagoraSettings = { ...DEFAULT_SETTINGS }
  private automations: Automation[] = []

  constructor(basePath: string) {
    this.dataDir = join(basePath, 'kagora-data')
    if (!existsSync(this.dataDir)) mkdirSync(this.dataDir, { recursive: true })
    this.load()
  }

  private load() {
    this.messages = readJson<ChatMessage[]>(join(this.dataDir, 'messages.json'), [], isArray)
    this.agents = readJson<Agent[]>(join(this.dataDir, 'agents.json'), [], isArray)
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...readJson<Partial<KagoraSettings>>(join(this.dataDir, 'settings.json'), {}, isPlainObject)
    }
    this.automations = readJson<Automation[]>(join(this.dataDir, 'automations.json'), [], isArray)
  }

  private saveMessages() {
    writeJsonAtomic(join(this.dataDir, 'messages.json'), this.messages)
  }

  private saveAgents() {
    writeJsonAtomic(join(this.dataDir, 'agents.json'), this.agents)
  }

  private saveSettings() {
    writeJsonAtomic(join(this.dataDir, 'settings.json'), this.settings)
  }

  getSettings(): KagoraSettings {
    return { ...this.settings }
  }

  updateSettings(partial: Partial<KagoraSettings>) {
    this.settings = { ...this.settings, ...partial }
    this.saveSettings()
  }

  addMessage(from: string, to: string, text: string): ChatMessage {
    const msg: ChatMessage = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      from,
      to,
      text,
      time: new Date().toISOString()
    }
    this.messages.push(msg)
    // Cap at 5000 messages, trim oldest 500 when exceeded
    if (this.messages.length >= 5000) {
      this.messages = this.messages.slice(-4500)
    }
    this.saveMessages()
    return msg
  }

  getMessages(channel: string): ChatMessage[] {
    if (channel === 'group') {
      return this.messages.filter(m => m.to === 'group')
    }
    if (channel === 'dm-log') {
      return this.messages.filter(m => m.to !== 'group')
    }
    return this.messages.filter(m =>
      (m.from === channel || m.to === channel) && m.to !== 'group'
    )
  }

  getAgents(): Agent[] {
    return this.agents
  }

  addAgent(agent: Agent) {
    this.agents.push(agent)
    this.saveAgents()
  }

  updateAgent(id: string, partial: Partial<Agent>) {
    const idx = this.agents.findIndex(a => a.id === id)
    if (idx >= 0) {
      this.agents[idx] = { ...this.agents[idx], ...partial }
      this.saveAgents()
    }
  }

  removeAgent(id: string) {
    this.agents = this.agents.filter(a => a.id !== id)
    this.saveAgents()
  }

  clearMessages() {
    this.messages = []
    this.saveMessages()
  }

  shouldClearOnExit(): boolean {
    return this.settings.clearChatOnExit
  }

  // Automations
  private saveAutomations() {
    writeJsonAtomic(join(this.dataDir, 'automations.json'), this.automations)
  }

  getAutomations(): Automation[] {
    return [...this.automations]
  }

  addAutomation(auto: Omit<Automation, 'id'>): Automation {
    const item: Automation = {
      ...auto,
      id: `auto-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    }
    this.automations.push(item)
    this.saveAutomations()
    return item
  }

  updateAutomation(id: string, partial: Partial<Automation>) {
    const idx = this.automations.findIndex(a => a.id === id)
    if (idx >= 0) {
      this.automations[idx] = { ...this.automations[idx], ...partial }
      this.saveAutomations()
    }
  }

  removeAutomation(id: string) {
    this.automations = this.automations.filter(a => a.id !== id)
    this.saveAutomations()
  }
}
