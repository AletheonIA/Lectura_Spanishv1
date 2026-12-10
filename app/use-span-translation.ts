'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { LatestRequest } from './latest-request';
import { boundedSelectionContext } from './selection-context';
import { preparedSelection, hasPreparedRange, type PassageProgress } from './passage-translation';
import { translateSelectedSpan } from './selection-translation';
import type { SelectionRange, Translation } from './types';

export function useSpanTranslation(source: string, selected: string, range: SelectionRange | null, passage: PassageProgress, enabled: boolean) {
  const projected = useMemo(() => enabled && range ? preparedSelection(passage.chunks, range, source) : null,
    [enabled, range, passage.chunks, source]);
  const context = enabled && range ? boundedSelectionContext(source, range) : '';
  const key = JSON.stringify([selected, range?.start, range?.end, context]);
  const requests = useRef(new LatestRequest());
  const cache = useRef(new Map<string, Translation>());
  const [retry, setRetry] = useState({ key: '', count: 0 });
  const attempt = retry.key === key ? retry.count : 0;
  const [state, setState] = useState<{ source: string; key: string; result?: Translation; error?: string; pending: boolean } | null>(null);
  const waiting = enabled && !projected && passage.pending && !(range && hasPreparedRange(passage.chunks, range, source));
  const unavailable = !attempt && (passage.errorCode === 'model_disabled' || passage.errorCode === 'not_configured' || passage.errorStatus === 429)
    ? passage.error : '';
  const ready = !!projected;
  useEffect(() => { cache.current.clear(); }, [source]);
  useEffect(() => {
    const manager = requests.current;
    const active = manager.begin();
    if (!enabled || ready) return () => manager.invalidate();
    const cached = cache.current.get(key);
    if (cached) {
      setState({ source, key, result: cached, pending: false });
      return () => manager.invalidate();
    }
    if (waiting || unavailable) return () => manager.invalidate();
    setState({ source, key, pending: true });
    void translateSelectedSpan(selected, context, active.signal).then(result => {
      if (!active.isCurrent()) return;
      cache.current.set(key, result);
      setState({ source, key, result, pending: false });
    }).catch(error => {
      if (active.isCurrent()) setState({ source, key, error: error instanceof Error ? error.message : 'Phrase translation is unavailable.', pending: false });
    });
    return () => manager.invalidate();
  }, [source, selected, context, key, enabled, waiting, ready, unavailable, attempt]);
  const current = state?.source === source && state.key === key ? state : null;
  const result = projected ?? current?.result ?? null;
  return {
    result,
    loading: enabled && !result && !unavailable && (waiting || !current || current.pending),
    preparing: waiting,
    error: result ? '' : unavailable || current?.error || '',
    retry() { setRetry(previous => ({ key, count: previous.key === key ? previous.count + 1 : 1 })); },
  };
}
