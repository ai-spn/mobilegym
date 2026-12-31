import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { NAVIGATION_DECLARATION, type TransitionId } from './navigation.declaration';

const TRANSITION_MAP = new Map<string, { to: string; mode: 'push' | 'replace' }>(
  NAVIGATION_DECLARATION.transitions.map((t) => [t.id, { to: t.to, mode: t.mode }]),
);

export function useAppNavigate() {
  const navigate = useNavigate();

  const go = useCallback(
    (id: TransitionId, _params?: Record<string, unknown>, options?: { mode?: 'push' | 'replace' }) => {
      const def = TRANSITION_MAP.get(id);
      if (!def) return;
      const mode = options?.mode ?? def.mode;
      navigate(def.to, { replace: mode === 'replace' });
    },
    [navigate],
  );

  const back = useCallback(
    (steps = 1) => {
      navigate(-Math.abs(steps));
    },
    [navigate],
  );

  return { go, back };
}
