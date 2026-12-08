import { useCallback, useEffect, useRef, useState } from 'react';

/** `active` is true for `ms` after `start()`. Used to hold a button after a 429. */
export function useCooldown(ms = 5000) {
  const [active, setActive] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const start = useCallback(() => {
    setActive(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setActive(false), ms);
  }, [ms]);
  return [active, start];
}
