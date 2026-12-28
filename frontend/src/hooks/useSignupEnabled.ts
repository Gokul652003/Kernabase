import { useEffect, useState } from 'react';
import { api } from '../lib/api';

/** Assumes signup is open until told otherwise; the server refuses it either way. */
export function useSignupEnabled(): boolean {
  const [enabled, setEnabled] = useState(true);

  useEffect(() => {
    let cancelled = false;
    api
      .authConfig()
      .then((config) => {
        if (!cancelled) setEnabled(config.signupEnabled);
      })
      .catch(() => {
        // Unreachable server: the form itself will report that when used.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return enabled;
}
