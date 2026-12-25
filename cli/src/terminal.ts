import { spawn, type ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline/promises'
import crossSpawn from 'cross-spawn'

/** The agent's sign-in running now, stopped with this CLI. */
export let running: ChildProcess | null = null
export const setRunning = (child: ChildProcess | null) => {
  running = child
}

/**
 * Runs an agent's sign-in in a terminal of its own (its screen needs one) and
 * returns what it printed. macOS and Linux use `script` to give it a PTY;
 * Windows has no `script`, so it runs the command right in this terminal.
 */
export const runInTerminal = ([command, ...pre]: string[], args: string[]) =>
  process.platform === 'win32' ? runInWindowsTerminal([command!, ...pre, ...args]) : runInScriptTerminal([command!, ...pre, ...args])

/**
 * On Windows, run the command interactively here and ask for the token it
 * printed. `stdio: 'inherit'` lets `claude setup-token` use the real console,
 * including Windows Terminal and PowerShell.
 */
const runInWindowsTerminal = (full: string[]) =>
  new Promise<string>((resolve, reject) => {
    const child = crossSpawn(full[0]!, full.slice(1), { stdio: 'inherit' })
    setRunning(child)
    let settled = false
    const finish = (fn: () => void) => {
      if (settled) return
      settled = true
      if (running === child) running = null
      fn()
    }
    child.on('error', (err) => finish(() => reject(err)))
    child.on('close', (code) => {
      if (code !== 0) {
        finish(() => reject(new Error(`Sign-in didn’t finish (exit ${code}).`)))
        return
      }
      const prompt = createInterface({ input: process.stdin, output: process.stderr })
      finish(() =>
        prompt
          .question('Paste the token printed above: ')
          .then((answer) => resolve(answer.trim()))
          .catch(reject)
          .finally(() => prompt.close()),
      )
    })
  })

/** Through `script`, which every macOS and Linux has: output is shown and captured. */
const runInScriptTerminal = (full: string[]) =>
  new Promise<string>((resolve, reject) => {
    const quoted = full.map((part) => `'${part.replace(/'/g, `'\\''`)}'`).join(' ')
    const [bin, scriptArgs] =
      process.platform === 'darwin' ? ['script', ['-q', '/dev/null', ...full]] : ['script', ['-q', '-e', '-c', quoted, '/dev/null']]
    const child = spawn(bin, scriptArgs as string[], { stdio: ['inherit', 'pipe', 'inherit'] })
    setRunning(child)
    let output = ''
    let settled = false

    const finish = (fn: () => void) => {
      if (settled) return
      settled = true
      if (running === child) running = null
      fn()
    }

    child.stdout!.on('data', (chunk: Buffer) => {
      process.stderr.write(chunk)
      output += chunk.toString('utf8')
    })
    child.on('error', (err) => {
      finish(() => reject(err))
    })
    child.on('close', (code) => {
      finish(() => (code === 0 ? resolve(output) : reject(new Error(`Sign-in didn’t finish (exit ${code}).`))))
    })
  })

/** The token in what `claude setup-token` printed: its screen's colors and line wraps taken out. */
export const claudeToken = (output: string) => {
  // eslint-disable-next-line no-control-regex
  const plain = output.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-?]*[ -/]*[@-~]|\x1b[@-Z\\-_]/g, '')
  const start = plain.lastIndexOf('sk-ant-oat')
  if (start < 0) return null
  // Spaces may come as cursor moves (taken out above), so the next line ("Store this token
  // securely…") can run straight on from the token: cut where its words start, spaced or not.
  const joined = plain.slice(start).replace(/\s+/g, '')
  const end = joined.search(/Storethistoken/i)
  return /^sk-ant-oat\d*-[\w-]{20,}/.exec(end < 0 ? joined : joined.slice(0, end))?.[0] ?? null
}
