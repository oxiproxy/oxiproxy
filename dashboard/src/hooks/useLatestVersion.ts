import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { systemService } from '@/lib/services';

export function useLatestVersion() {
  const { isAdmin } = useAuth();
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    systemService.getLatestVersion().then(result => {
      if (active && result.success && result.data) setVersion(result.data.latestVersion);
    }).catch(() => { /* Version information is optional when the release service is unavailable. */ });
    return () => { active = false; };
  }, [isAdmin]);
  return version;
}
