import { productionArtworkUrl, productionPublicationEnabled } from './identity.js';

type Session = {value: string; expires: number};
export function createStorageWriter(fetcher = fetch, env = process.env, now = Date.now) {
  let active: Session | undefined;
  let pending: Promise<string> | undefined;
  return async function token() {
    if (!productionPublicationEnabled(env)) throw Error('storage-writer-disabled');
    if (active && active.expires-now()>60_000) return active.value;
    if (pending) return pending;
    const email=env.AERO_ART003_STORAGE_WRITER_EMAIL;
    const password=env.AERO_ART003_STORAGE_WRITER_PASSWORD;
    const userId=env.AERO_ART003_STORAGE_WRITER_UID;
    if (!email || !password || !userId) throw Error('storage-writer-unavailable');
    pending=(async()=>{
      const started=now();
      const response=await fetcher(productionArtworkUrl+'/auth/v1/token?grant_type=password',{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),
        headers:{apikey:env.AERO_ART003_KEY!, 'Content-Type':'application/json'},
        body:JSON.stringify({email,password}),
      });
      if (!response.ok) throw Error('storage-writer-unavailable');
      const data=await response.json();
      if (data?.user?.id!==userId || typeof data.access_token!=='string' ||
          !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(data.access_token) ||
          data.access_token.length>8192 || !Number.isSafeInteger(data.expires_in) || data.expires_in<120 ||
          data.expires_in>7200) throw Error('storage-writer-unavailable');
      active={value:data.access_token,expires:started+data.expires_in*1000};
      return active.value;
    })().finally(()=>{pending=undefined;});
    return pending;
  };
}
export const productionStorageToken=createStorageWriter();
