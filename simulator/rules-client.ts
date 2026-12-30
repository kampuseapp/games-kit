// The simulator's line to the rules worker (runner.ts): one question at a time, each with a time limit. Rules that never answer (a loop
// that does not end) get the worker stopped and started again. Answers are read as Kampüse reads them (host/verify.ts).
import { readAnswer, type Answer } from '../host/verify'
import type { RunnerAsk } from '../host/answer'
import type { Has, Note } from '../src/judge'
import type { RunnerReq, RunnerRes } from './runner'

type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never
type Ok = Extract<RunnerRes, { ok: true }>
/** How long a call may take before the worker is stopped (ms). */
const STUCK_MS = 2_000

export class RulesRunner {
  private worker!: Worker
  private next = 1
  private waiting = new Map<number, { resolve: (res: RunnerRes) => void; reject: (e: Error) => void; timer: number }>()
  private loading: Promise<Has> | null = null
  /** The optional functions the rules have, once loaded. */
  has: Has | null = null

  constructor(readonly url: string, private note: (n: Note) => void = () => undefined) {
    this.spawn()
  }

  private spawn() {
    this.worker = new Worker(new URL('./runner.ts', import.meta.url), { type: 'module' })
    this.worker.onmessage = (e: MessageEvent<RunnerRes>) => {
      const wait = this.waiting.get(e.data.id)
      if (!wait) return
      clearTimeout(wait.timer)
      this.waiting.delete(e.data.id)
      wait.resolve(e.data)
    }
    this.worker.onerror = (e) => {
      e.preventDefault()
      this.failAll(new Error(`The rules worker failed: ${e.message || 'see the browser console'}`))
    }
    this.has = null
    this.loading = null
  }

  private failAll(error: Error) {
    for (const wait of this.waiting.values()) {
      clearTimeout(wait.timer)
      wait.reject(error)
    }
    this.waiting.clear()
  }

  private read(text: string, op: 'has' | 'step' | 'bot', players: number): Answer {
    for (const n of (JSON.parse(text) as { notes?: Note[] }).notes ?? []) this.note(n)
    return readAnswer(text, op, players)
  }

  /** Loads the rules module (again after a restart). */
  load(): Promise<Has> {
    this.loading ??= this.send({ op: 'load', url: `${this.url}?t=${Date.now()}` }, 10_000).then((res) => (this.has = (this.read(res.text!, 'has', 0) as { has: Has }).has))
    return this.loading
  }

  /** Asks the rules something, once they are loaded. Rejects when they fail, answer nonsense, or do not answer. */
  async ask(ask: RunnerAsk, players: number): Promise<Answer> {
    await this.load()
    return this.read((await this.send({ op: 'ask', ask }, STUCK_MS)).text!, ask.op, players)
  }

  async run(req: WithoutId<Extract<RunnerReq, { op: 'replay' | 'fuzz' }>>, ms: number): Promise<Ok> {
    await this.load()
    return this.send(req, ms)
  }

  private send(req: WithoutId<RunnerReq>, ms: number): Promise<Ok> {
    const id = this.next++
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.waiting.delete(id)
        this.worker.terminate()
        this.failAll(new Error('The rules were stopped too.'))
        this.spawn()
        reject(new Error(`The rules did not answer within ${ms / 1000} s (a loop that never ends?). They were stopped and loaded again.`))
      }, ms)
      this.waiting.set(id, { resolve: (res) => (res.ok ? resolve(res) : reject(new Error(res.error))), reject, timer })
      this.worker.postMessage({ ...req, id } as RunnerReq)
    })
  }

  terminate() {
    this.failAll(new Error('The game was closed.'))
    this.worker.terminate()
  }
}
