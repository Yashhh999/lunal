import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const child = new EventEmitter()
const question = vi.fn()
const close = vi.fn()

vi.mock('cross-spawn', () => ({ default: vi.fn(() => child) }))
vi.mock('node:readline/promises', () => ({ createInterface: vi.fn(() => ({ question, close })) }))

const realPlatform = process.platform
const setPlatform = (platform: NodeJS.Platform) => Object.defineProperty(process, 'platform', { value: platform, configurable: true })

beforeEach(() => {
  child.removeAllListeners()
  vi.clearAllMocks()
  question.mockReset()
  close.mockReset()
  setPlatform('win32')
})
afterEach(() => setPlatform(realPlatform))

describe('CLI terminal sign-in', () => {
  test('on Windows, runs the command interactively and accepts the pasted token', async () => {
    question.mockResolvedValue('  sk-ant-oat01-abcdefghijklmnopqrstuvwx  ')
    const { runInTerminal, claudeToken } = await import('../src/terminal.ts')
    const result = runInTerminal(['claude'], ['setup-token'])
    child.emit('close', 0)
    const token = await result
    expect(token).toBe('sk-ant-oat01-abcdefghijklmnopqrstuvwx')
    expect(claudeToken(token)).toBe(token)
    expect(question).toHaveBeenCalledWith('Paste the token printed above: ')
    await vi.waitFor(() => expect(close).toHaveBeenCalled())
    const crossSpawn = (await import('cross-spawn')).default
    expect(crossSpawn).toHaveBeenCalledWith('claude', ['setup-token'], { stdio: 'inherit' })
  })

  test('on Windows, a failed sign-in rejects without asking for a token', async () => {
    const { runInTerminal } = await import('../src/terminal.ts')
    const result = runInTerminal(['claude'], ['setup-token'])
    child.emit('close', 1)
    await expect(result).rejects.toThrow('Sign-in didn’t finish (exit 1).')
    expect(question).not.toHaveBeenCalled()
  })

  test('on Windows, a spawn error rejects', async () => {
    const { runInTerminal } = await import('../src/terminal.ts')
    const result = runInTerminal(['claude'], ['setup-token'])
    child.emit('error', new Error('claude not found'))
    await expect(result).rejects.toThrow('claude not found')
    expect(question).not.toHaveBeenCalled()
  })

  test('claudeToken takes the token out of colored, wrapped output', async () => {
    const { claudeToken } = await import('../src/terminal.ts')
    const output = '\x1b[32msk-ant-oat01-abcdefghijklmnopqrstuvwx\x1b[0mStore this token securely'
    expect(claudeToken(output)).toBe('sk-ant-oat01-abcdefghijklmnopqrstuvwx')
    expect(claudeToken('nothing here')).toBeNull()
  })
})
