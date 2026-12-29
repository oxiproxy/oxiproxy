import { useCallback, useEffect, useState } from 'react';
import type { ApiResponse } from '@/lib/types';

// A manual reload keeps the previous snapshot. Superseded requests cannot overwrite a newer result.
export function useResource<T>(request: () => Promise<ApiResponse<T>>) {
  const [data, setData] = useState<T>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    request().then(response => {
      if (!active) return;
      if (response.success && response.data != null) {
        setData(response.data);
        setError('');
      } else {
        setError(response.message || '加载失败，请重试');
      }
    }).catch(() => {
      if (active) setError('无法加载数据，请检查网络后重试');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [request, revision]);

  const reload = useCallback(() => {
    setLoading(true);
    setRevision(value => value + 1);
  }, []);
  return { data, loading, error, reload };
}
