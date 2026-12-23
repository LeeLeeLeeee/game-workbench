import { useCallback, useRef } from 'react'

/** Marks a read as it starts; what it returns says whether no later one has started, so a late answer never replaces a newer one. */
export function useNewest(): () => () => boolean {
  const count = useRef(0)
  return useCallback(() => {
    const mine = ++count.current
    return () => mine === count.current
  }, [])
}
