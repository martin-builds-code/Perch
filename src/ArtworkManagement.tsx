import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import './artworkManagement.css';
import { ArtworkRequestShare, artworkRequestText } from './ArtworkRequestShare';
import type { ArtworkOperatorAlias } from './artwork';

type Sighting = {at: string; callsign: string | null; type: string; model: string | null;
  identifier: string | null; operator: string | null; basis: string | null};
type Entry = {
  id: string; revision: number; type_code: string; brand: string;
  manufacturer: string; model: string; provenance: string; active: boolean;
  asset: {src: string; webp?: string};
  sighting?: Sighting | null;
};
type Group = {
  visual_type: string; brand: string; encounters: number; missing: string[];
  override_reason: string | null; retry_after: string | null; leased: boolean; generation: number;
};
type Catalogue = {
  assets: Entry[];
  reviews?: Entry[];
  sightings?: Record<string,Sighting>;
  assetCount: number;
  operatorAliases: ArtworkOperatorAlias[];
  aliases: {type_code: string; visual_type: string; reason: string}[];
  queue: Group[];
  audit: {event_id: number; at: string; action: string; target: string; reason: string}[];
  history: {id: string; run_id: string; visual_type: string; brand: string; started_at: string;
    expires_at: string; status: string; reason: string | null}[];
};
type Change = Record<string, unknown> & {action: string};
const endpoint='/api/artwork-manage';
const pathOf = (path: string) => path.startsWith('/aircraft/') ? path :
  '/api/artwork-image?file='+encodeURIComponent(path);
const dateTime = (value: string) => new Date(value).toLocaleString();
const errors: Record<string,string> = {
  'revision-conflict': 'The active revision changed. Refresh and select the current revision.',
  'incompatible-alias': 'Choose an active visual family. Aliases cannot chain, hide an exact catalogue entry, or move an existing queue group.',
  'unsupported-replacement': 'This fallback image has no aircraft-type request group.',
  'invalid-correction': 'Choose a different compatible aircraft or artwork brand code.',
  'invalid-feedback': 'Choose a reason and keep notes under 160 characters.',
  'request-changed': 'This request is no longer outstanding or has changed. Check the updated queue.',
  'request-claimed': 'This request has active artwork work. Try again after the claim ends.',
  'group-missing': 'The request group no longer exists.',
  'operator-alias-conflict': 'An overlapping identifier is assigned a different brand for this aircraft type.',
  'artwork-unavailable': 'The isolated artwork database is unavailable. Try again when it is online.',
};

const reviewActions=['approve','review-reject','correct-identity'];
const reasons={spelling:'Spelling', 'wrong-livery':'Wrong livery', 'wrong-aircraft':'Wrong aircraft',
  quality:'Image quality', other:'Other'};
const identityBasis: Record<string,string> = {'current-operator':'Current operator evidence',
  'type-scoped-callsign':'Callsign and aircraft type','owner-approved-identifier':'Owner-approved identifier',
  callsign:'Callsign inference','enriched-association':'Enriched association'};

function SightingDetails({ sighting }: { sighting?: Sighting | null }) {
  if (!sighting) return <p>No representative sighting available.</p>;
  const time=new Date(sighting.at).toISOString().replace('T',' ').replace(/\.\d+Z$/,' UTC');
  return <dl className="artwork-sighting">
    <div><dt>Sighted</dt><dd>{time}</dd></div>
    <div><dt>Callsign</dt><dd>{sighting.callsign||'Unavailable'}</dd></div>
    <div><dt>Aircraft</dt><dd>{[sighting.type,sighting.model].filter(Boolean).join(' · ')}</dd></div>
    <div><dt>Registration or hex</dt><dd>{sighting.identifier||'Unavailable'}</dd></div>
    <div><dt>Operator</dt><dd>{sighting.operator||'Unresolved'}{sighting.basis&&' · '+(identityBasis[sighting.basis]??'')}</dd></div>
  </dl>;
}

export default function ArtworkManagement() {
  const [catalogue,setCatalogue]=useState<Catalogue>();
  const [tab,setTab]=useState<'review'|'catalogue'|'queue'|'history'>('review');
  const [requestPage,setRequestPage]=useState(0);
  const [requestFilter,setRequestFilter]=useState<'outstanding'|'fulfilled'>('outstanding');
  const [requests,setRequests]=useState<{outstanding:number; fulfilled:number; total:number; items:Group[]}>();
  const [requestError,setRequestError]=useState(false);
  const [requestRefresh,setRequestRefresh]=useState(0);
  const [filter,setFilter]=useState('');
  const [page,setPage]=useState(0);
  const [selected,setSelected]=useState('');
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const [change,setChange]=useState<Change>();
  const [reason,setReason]=useState('');
  const confirmation=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{if (change) confirmation.current?.focus();},[change]);
  const read=useCallback(async (signal?: AbortSignal) => {
    const response=await fetch(endpoint+'?page='+page,{cache:'no-store',signal});
    if (response.status===401) window.dispatchEvent(new Event('aero-auth-required'));
    if (!response.ok) throw Error(errors['artwork-unavailable']);
    const result=await response.json() as Catalogue;
    setCatalogue(result);
  },[page]);
  useEffect(()=>{
    const controller=new AbortController();
    void read(controller.signal).catch((error: Error)=>{
      if (!controller.signal.aborted) setNotice(error.message);
    });
    return ()=>controller.abort();
  },[read]);
  useEffect(()=>{
    if (tab!=='queue') return;
    const controller=new AbortController();
    void fetch(endpoint+'?requests='+requestFilter+'&page='+requestPage, {cache:'no-store',signal:controller.signal})
      .then(async response=>{
        if (response.status===401) window.dispatchEvent(new Event('aero-auth-required'));
        if (!response.ok) throw Error();
        const result=await response.json();
        if (!controller.signal.aborted) { setRequests(result); setRequestError(false); }
      }).catch(()=>{if (!controller.signal.aborted) setRequestError(true);});
    return ()=>controller.abort();
  },[tab,requestFilter,requestPage,catalogue,requestRefresh]);
  function confirm(action: Change) {setReason('');setChange(action);}
  async function refresh() {
    setBusy(true);
    setNotice('');
    try {await read();}
    catch {setNotice(errors['artwork-unavailable']);}
    finally {setBusy(false);}
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!change || busy) return;
    const form=new FormData(e.currentTarget as HTMLFormElement);
    const deletion=change.action==='cancel-request';
    const review=reviewActions.includes(change.action);
    if (!deletion && !review && !reason.trim()) return;
    const category=form.get('category');
    const correction=change.action==='correct-identity' ? {
      nextType:String(form.get('nextType')).trim().toUpperCase(),nextBrand:String(form.get('nextBrand')).trim().toUpperCase(),
    } : {};
    setBusy(true);
    setNotice('');
    try {
      const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({...change,...correction,...(category ? {category} : {}),reason:reason.trim()})});
      if (response.status===401) window.dispatchEvent(new Event('aero-auth-required'));
      const result=await response.json();
      if (deletion && (response.ok || response.status===409)) {
        setChange(undefined);
        setRequests(undefined);
        setRequestPage(0);
        setRequestRefresh(value=>value+1);
      }
      if (!response.ok) throw Error(errors[result.error]??'The change could not be saved.');
      setChange(undefined);
      if (deletion) {
        setNotice('Request deleted. A later qualifying sighting can bring it back.');
        return;
      }
      try { await read(); setNotice('Change saved.'); }
      catch {setNotice('Change saved. Refresh to see the updated catalogue.');}
    } catch (error) { setNotice((error as Error).message); }
    finally {setBusy(false);}
  }
  const entries=catalogue?.assets.filter(a=>[a.id,a.manufacturer,a.model,a.type_code,a.brand]
    .join(' ').toLowerCase().includes(filter.trim().toLowerCase()))??[];
  const entryKey=(a: Entry)=>a.id+'/'+a.revision;
  const entry=entries.find(a=>entryKey(a)===selected)??entries[0];
  return <main className="artwork-management">
    <header>
      <div><h1>Aircraft artwork</h1><p>{import.meta.env.VITE_AERO_ART003_PRODUCTION==='true' ?
        'Production artwork catalogue' : 'Isolated Preview · encounter collection is off'}</p></div>
      <button type="button" disabled={busy} onClick={()=>void refresh()}>Refresh</button>
    </header>
    <nav aria-label="Artwork management sections">
      <button aria-pressed={tab==='review'} onClick={()=>setTab('review')}>Awaiting review</button>
      <button aria-pressed={tab==='catalogue'} onClick={()=>setTab('catalogue')}>Catalogue</button>
      <button aria-pressed={tab==='queue'} onClick={()=>setTab('queue')}>Requests</button>
      <button aria-pressed={tab==='history'} onClick={()=>setTab('history')}>History</button>
    </nav>
    {notice&&<p role="status">{notice}</p>}
    {!catalogue&&!notice&&<p>Loading artwork…</p>}
    {change&&<form className="artwork-panel" onSubmit={submit}>
      <h2 ref={confirmation} tabIndex={-1}>{change.action==='cancel-request'?'Delete this request':change.action==='approve'?'Approve this revision':change.action==='review-reject'?'Reject this illustration':change.action==='correct-identity'?'Correct request identity':change.action==='replace'?'Request replacement':change.action==='priority'?
        change.enabled?'Raise request priority':'Restore frequency order':change.action==='operator-alias'?'Review operator artwork alias':String(change.action).replace(/^./,c=>c.toUpperCase())}</h2>
      <p>{String(change.id??[change.type,change.identifier,change.brand??change.family].filter(Boolean).join(' / '))}</p>
      {change.action==='cancel-request'&&<p>This removes the request from the active queue. A later qualifying sighting can bring it back.</p>}
      {change.action==='replace'&&<p>The current revision stays visible until a replacement is published.</p>}
      {['disable','reject'].includes(change.action)&&
        <p>The selected revision will leave the display. Its files and decision will remain in history.</p>}
      {change.action==='alias'&&typeof change.family==='string'&&
        <label><input type="checkbox" required/> I confirm that these airframes are visually compatible.</label>}
      {change.action==='review-reject'&&<p>This revision will leave the display. A suitable prior accepted revision can return while the replacement is queued.</p>}
      {change.action==='correct-identity'&&<>
        <p>Correct this request only. Its original identity and decision remain in history.</p>
        <label>Correct aircraft type<input name="nextType" defaultValue={String(change.type??'')} pattern="[A-Za-z][A-Za-z0-9]{1,3}" maxLength={4} required/></label>
        <label>Correct artwork brand<input name="nextBrand" defaultValue={String(change.brand??'')} pattern="[A-Za-z]{3}|[Nn][Ww][Aa][Aa]|[Nn][Ee][Uu][Tt][Rr][Aa][Ll]|[Aa][Ii][Rr][Bb][Uu][Ss]" maxLength={7} required/></label>
      </>}
      {change.action==='cancel-request' ? null : reviewActions.includes(change.action) ? change.action!=='approve'&&<>
        <label htmlFor="artwork-review-category">Reason</label><select id="artwork-review-category" name="category"><option value="">Optional</option>{Object.entries(reasons).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>
        <label>Artwork feedback (optional)<input value={reason} maxLength={160} onChange={e=>setReason(e.target.value)}/></label>
        <p>Include only details relevant to the replacement artwork.</p>
      </> : <label>Reason<input value={reason} maxLength={240} required onChange={e=>setReason(e.target.value)}/></label>}
      <div className="artwork-actions">
        <button disabled={busy} type="submit">{change.action==='cancel-request' ? 'Delete request' : 'Confirm change'}</button>
        <button disabled={busy} type="button" onClick={()=>setChange(undefined)}>Cancel</button>
      </div>
    </form>}
    {catalogue&&tab==='review'&&<section aria-label="Awaiting review">
      {!catalogue.reviews?.length&&<p>No illustrations awaiting review.</p>}
      <div className="artwork-review-list">{catalogue.reviews?.map(a=><article className="artwork-panel artwork-review" key={entryKey(a)}>
        <picture>{a.asset.webp&&<source srcSet={pathOf(a.asset.webp)} type="image/webp"/>}
          <img loading="lazy" src={pathOf(a.asset.src)} alt={a.manufacturer+' '+a.model+' '+a.brand}/></picture>
        <div><h2>{a.manufacturer} {a.model}</h2><p>{a.type_code} · {a.brand} · Revision {a.revision} · {a.active?'Active':'Retired'}</p>
          <SightingDetails sighting={a.sighting}/>
          <div className="artwork-actions">
            <button onClick={()=>confirm({action:'approve',id:a.id,revision:a.revision})}>Approve</button>
            <button onClick={()=>confirm({action:'review-reject',id:a.id,revision:a.revision})}>Reject illustration</button>
            <button onClick={()=>confirm({action:'correct-identity',id:a.id,revision:a.revision,type:a.type_code,brand:a.brand})}>Correct identity</button>
          </div>
        </div>
      </article>)}</div>
    </section>}
    {catalogue&&tab==='catalogue' &&<>
      <div className="artwork-columns">
        <section className="artwork-panel">
          <h2>Catalogue</h2>
          {catalogue.assetCount>64&&<div className="artwork-actions">
            <button disabled={page===0} onClick={()=>setPage(page-1)}>Previous page</button>
            <span>Page {page+1} of {Math.ceil(catalogue.assetCount/64)}</span>
            <button disabled={(page+1)*64>=catalogue.assetCount} onClick={()=>setPage(page+1)}>Next page</button>
          </div>}
          <label>{catalogue.assetCount>64?'Filter this page by type, model or brand':'Filter by type, model or brand'}<input value={filter} onChange={e=>setFilter(e.target.value)}/></label>
          <label>Artwork revision<select value={entry?entryKey(entry):''} onChange={e=>setSelected(e.target.value)}>
            {!entries.length&&<option value="">No matching artwork</option>}
            {entries.map(a=><option key={entryKey(a)} value={entryKey(a)}>
              {a.type_code} · {a.brand} · r{a.revision} {a.active?'':'· retired'}
            </option>)}
          </select></label>
          {entry&&<>
            <h3>{entry.manufacturer} {entry.model}</h3>
            <p>{entry.type_code} · {entry.brand} · Revision {entry.revision} · {entry.active?'Active':'Retired'}</p>
            <p>{entry.provenance}</p>
            <div className="artwork-actions">
              {entry.active&&['disable','reject',...(['HELI','GENERIC'].includes(entry.type_code)?[]:['replace'])].map(action=>
                <button key={action} onClick={()=>confirm({action,id:entry.id,revision:entry.revision})}>
                  {action==='replace'?'Request replacement':action==='reject'?'Reject':'Disable'}
                </button>)}
            </div>
          </>}
        </section>
        {entry&&<section className="artwork-panel">
          <h2>Image preview</h2>
          <picture key={entryKey(entry)}>
            {entry.asset.webp&&<source srcSet={pathOf(entry.asset.webp)} type="image/webp"/>}
            <img src={pathOf(entry.asset.src)} alt={entry.manufacturer+' '+entry.model+' artwork'}/>
          </picture>
          <p>Before publication, check that the airline name and tail lettering are legible and spelled correctly.</p>
        </section>}
      </div>
      <section className="artwork-panel">
        <h2>Compatible visual families</h2>
        <ul>{catalogue.aliases.map(a=><li key={a.type_code}>
          {a.type_code} → {a.visual_type} · {a.reason}{' '}
          <button onClick={()=>confirm({action:'alias',type:a.type_code,family:null})}>Remove {a.type_code} alias</button>
        </li>)}</ul>
        <form onSubmit={e=>{
          e.preventDefault();
          const form=new FormData(e.currentTarget);
          confirm({action:'alias',type:String(form.get('type')).trim().toUpperCase(),
            family:String(form.get('family')).trim().toUpperCase(),compatible:true});
        }}>
          <label>Aircraft type<input name="type" pattern="[A-Za-z][A-Za-z0-9]{1,3}" maxLength={4} required/></label>
          <label>Compatible family code<input name="family" pattern="[A-Za-z][A-Za-z0-9]{1,3}" maxLength={4} required/></label>
          <button>Review alias</button>
        </form>
      </section>
      <section className="artwork-panel">
        <h2>Operator artwork aliases</h2>
        <p>Use exact flight identifiers unless a whole callsign prefix is approved for the specific aircraft type.</p>
        <ul>{catalogue.operatorAliases.map(rule=><li key={rule.type_code+rule.kind+rule.identifier}>
          {rule.type_code} · {rule.kind} {rule.identifier} → {rule.brand} · {rule.reason}{' '}
          <button onClick={()=>confirm({action:'operator-alias',type:rule.type_code,kind:rule.kind,
            identifier:rule.identifier,brand:null})}>Remove {rule.identifier} alias</button>
        </li>)}</ul>
        <form onSubmit={e=>{
          e.preventDefault();
          const form=new FormData(e.currentTarget);
          confirm({action:'operator-alias',type:String(form.get('type')).trim().toUpperCase(),
            kind:form.get('kind'),identifier:String(form.get('identifier')).trim().toUpperCase(),
            brand:String(form.get('brand')).trim().toUpperCase()});
        }}>
          <label>Aircraft type<input name="type" maxLength={4} required/></label>
          <label>Match<select name="kind"><option value="exact">Exact flight identifier</option>
            <option value="prefix">Approved callsign prefix</option></select></label>
          <label>Flight identifier or prefix<input name="identifier" maxLength={8} required/></label>
          <label>Artwork brand code<input name="brand" maxLength={4} required/></label>
          <button>Review operator alias</button>
        </form>
      </section>
    </>}
    {catalogue&&tab==='queue'&&<section className="artwork-panel">
      <h2>Ranked requests</h2>
      <p>Owner overrides come first, then encounter frequency. An owner-requested replacement can have zero encounters.</p>
      {requestFilter==='outstanding' && <p>To hand off a request, choose Faffbot in the share sheet or copy the text, then send it there.</p>}
      {requestError && <p role="alert">Requests are unavailable. Refresh to try again.</p>}
      {!requests && !requestError && <p>Loading requests…</p>}
      {requests && <p>Outstanding {requests.outstanding} · Fulfilled {requests.fulfilled} · Total {requests.total}</p>}
      <label>Status <select value={requestFilter} onChange={event=>{
        setRequests(undefined); setRequestPage(0);
        setRequestFilter(event.target.value as 'outstanding'|'fulfilled');
      }}><option value="outstanding">Outstanding</option><option value="fulfilled">Fulfilled</option></select></label>
      {requests && !requests.items.length && <p>No {requestFilter} requests on this page.</p>}
      <ol>{requests?.items.map(g=><li key={g.visual_type+'/'+g.brand}>
        <h3>{g.visual_type} / {g.brand}</h3>
        <p>{g.encounters} encounters · {g.missing.length ? 'Missing '+g.missing.join(' + ') : 'Fulfilled'}</p>
        {requestFilter==='outstanding' && <>
        <p>{g.override_reason?'Priority override · '+g.override_reason:'Frequency order'}
          {g.leased?' · Claimed':''}
          {g.retry_after&&Date.parse(g.retry_after)>Date.now()?' · Retry after '+dateTime(g.retry_after):''}</p>
        <SightingDetails sighting={catalogue.sightings?.[g.visual_type+'/'+g.brand]}/>
        <div className="artwork-actions">
          <ArtworkRequestShare text={artworkRequestText(g.visual_type,g.brand,g.missing)}/>
          <button disabled={g.leased || !Number.isInteger(g.generation) || busy} onClick={()=>confirm({
            action:'cancel-request',type:g.visual_type,brand:g.brand,generation:g.generation,
          })}>Delete request</button>
        </div>
        <button onClick={()=>confirm({action:'correct-identity',type:g.visual_type,brand:g.brand})}>Correct identity</button>{' '}
        <button onClick={()=>confirm({action:'priority',type:g.visual_type,brand:g.brand,enabled:!g.override_reason})}>
          {g.override_reason?'Restore frequency order':'Raise priority'}
        </button>
      </>}</li>)}</ol>
      <button disabled={requestPage===0} onClick={()=>{setRequests(undefined);setRequestPage(p=>p-1);}}>Previous</button>{' '}
      <button disabled={!requests || (requestPage+1)*25>=requests[requestFilter]}
        onClick={()=>{setRequests(undefined);setRequestPage(p=>p+1);}}>Next</button>

    </section>}
    {catalogue&&tab==='history'&&<>
      <section className="artwork-panel">
        <h2>Generation history</h2>
        {!catalogue.history.length&&<p>No generation runs have started.</p>}
        <ul>{catalogue.history.map(r=><li key={r.id}>{r.visual_type} / {r.brand} · {dateTime(r.started_at)} ·{' '}
          {r.status==='claimed'&&Date.parse(r.expires_at)<=Date.now()?'expired':r.status} · Run {r.run_id}
          {r.reason?' · '+r.reason:''}</li>)}</ul>
      </section>
      <section className="artwork-panel">
        <h2>Catalogue decisions</h2>
        <ul>{catalogue.audit.map(a=><li key={a.event_id}>
          {a.action} · {a.target} · {dateTime(a.at)}<br/>{a.reason}
        </li>)}</ul>
      </section>
    </>}
  </main>;
}
