import { useEffect, useState } from 'react';
import { catalogueRefreshMs,parseDynamicCatalogue } from './dynamicArtwork';
import type { ArtworkManifest } from './artwork';

export function useArtworkCatalogue(enabled: boolean) {
  const [remote, setRemote] = useState<ArtworkManifest>();
  const [phase, setPhase] = useState<'loading'|'fallback'|'connected'>('loading');
  useEffect(() => {
    if (!enabled) return;
    let stopped = false, busy = false, etag: string | null = null;
    let abort: AbortController | undefined;
    const refresh = async () => {
      if (stopped || busy || document.visibilityState==='hidden') return;
      busy=true;
      abort=new AbortController();
      const timeout=setTimeout(()=>abort?.abort(),4000);
      try {
        const response=await fetch('/api/artwork',{cache:'no-store',signal:abort.signal,
          headers:etag?{'If-None-Match':etag}:{}});
        if (response.status===304) return;
        if (!response.ok) throw Error('catalogue-unavailable');
        const manifest=parseDynamicCatalogue(await response.json());
        if (!manifest) throw Error('catalogue-invalid');
        if (!stopped) { etag=response.headers.get('ETag'); setRemote(manifest); setPhase('connected'); }
      } catch { if (!stopped) { etag=null; setRemote(undefined); setPhase('fallback'); } }
      finally { clearTimeout(timeout); busy=false; }
    };
    void refresh();
    const timer=setInterval(()=>void refresh(),catalogueRefreshMs);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{ stopped=true; abort?.abort(); clearInterval(timer); document.removeEventListener('visibilitychange',refresh); };
  },[enabled]);
  return {remote,phase};
}
