import { useEffect, useRef, useState } from "react"

// Runs each job in a worker. An idle worker is reused; a busy one is terminated,
// so stale computations never pile up. The previous output stays until the next one.
export function useWorker<Job, Out>(create: () => Worker, job: Job | null) {
  const [state, setState] = useState<{ job: Job; out: Out | null }>()
  const worker = useRef<{ w: Worker; busy: boolean }>(null)

  useEffect(() => () => {
    worker.current?.w.terminate()
    worker.current = null
  }, [])

  useEffect(() => {
    if (!job) return
    if (worker.current?.busy) {
      worker.current.w.terminate()
      worker.current = null
    }
    const current = (worker.current ??= { w: create(), busy: false })
    current.busy = true
    current.w.onmessage = (e: MessageEvent<Out>) => {
      current.busy = false
      setState({ job, out: e.data })
    }
    current.w.onerror = () => {
      current.w.terminate()
      worker.current = null
      setState({ job, out: null })
    }
    current.w.postMessage(job)
  }, [job, create])

  const done = state?.job === job
  return { out: state?.out ?? null, busy: !!job && !done, failed: !!job && done && !state?.out }
}
