import { useCallback, useEffect, useRef, useState } from 'react';

export type Resource<T> =
  | { status: 'loading'; data?: undefined; error?: undefined }
  | { status: 'error'; data?: T; error: Error }
  | { status: 'ready'; data: T; error?: undefined };

/** Loads once, keeps the last good data while refreshing, and refreshes on an interval if asked. */
export function useResource<T>(load: () => Promise<T>, refreshMs?: number): Resource<T> & { reload: () => void } {
  const [state, setState] = useState<Resource<T>>({ status: 'loading' });
  const loadRef = useRef(load);
  loadRef.current = load;

  const reload = useCallback(() => {
    loadRef
      .current()
      .then((data) => setState({ status: 'ready', data }))
      .catch((error: Error) => setState((s) => ({ status: 'error', error, data: s.data })));
  }, []);

  useEffect(() => {
    reload();
    if (!refreshMs) return;
    const t = setInterval(reload, refreshMs);
    return () => clearInterval(t);
  }, [reload, refreshMs]);

  return { ...state, reload };
}
