/** Coalesce changes and retry an unstable snapshot only while the window is visible. */
export function watchTodo<T>(read: () => Promise<T>, show: (result: T | null) => void) {
  let alive = true
  let loading = false
  let pending = false
  let delay = 150
  let timer: number | undefined
  const waiters: (() => void)[] = []

  const schedule = (): void => {
    if (!alive || loading || document.hidden) return
    window.clearTimeout(timer)
    timer = window.setTimeout(fetch, delay)
  }
  const fetch = async (): Promise<void> => {
    loading = true
    pending = false
    const complete = waiters.splice(0)
    try {
      const result = await read()
      delay = 150
      if (alive && !pending) show(result)
    } catch {
      delay = Math.min(delay * 2, 2000)
      pending = true
    } finally {
      loading = false
      complete.forEach((done) => done())
      if (pending) schedule()
    }
  }
  const load = (): void => {
    show(null)
    pending = true
    schedule()
  }
  const visibility = (): void => {
    window.clearTimeout(timer)
    if (!document.hidden) load()
  }
  document.addEventListener('visibilitychange', visibility)
  load()
  return {
    load,
    refresh: () => new Promise<void>((done) => {
      waiters.push(done)
      load()
    }),
    stop: () => {
      alive = false
      document.removeEventListener('visibilitychange', visibility)
      window.clearTimeout(timer)
      waiters.forEach((done) => done())
    }
  }
}
