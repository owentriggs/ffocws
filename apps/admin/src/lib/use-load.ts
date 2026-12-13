import { useCallback, useEffect, useState } from 'react'

export type Load<T> = { data: T | undefined; error: unknown; loading: boolean; reload: () => void }

/** Runs `fn` when `deps` change and on reload(); drops answers that arrive after a newer request. */
export function useLoad<T>(fn: () => Promise<T>, deps: readonly unknown[]): Load<T> {
  const [data, setData] = useState<T>()
  const [error, setError] = useState<unknown>()
  const [loading, setLoading] = useState(true)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let current = true
    setLoading(true)
    setError(undefined)
    fn().then(
      (v) => current && (setData(v), setLoading(false)),
      (e: unknown) => current && (setError(e), setLoading(false)),
    )
    return () => {
      current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick])

  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { data, error, loading, reload }
}
