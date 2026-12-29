import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { DisplayNavigation } from './DisplayNavigation';
import { artworkOutcomes, typeReference } from './statisticsData';
import type { Ranking, Statistics } from './statisticsData';
import './statistics.css';

type Result =
  | { days: number; status: 'ready'; data: Statistics }
  | { days: number; status: 'disabled' | 'unavailable' };

const count = new Intl.NumberFormat('en-GB');
const localTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London', dateStyle: 'medium', timeStyle: 'short',
});
const dayLabel = (date: string) => date.slice(8) + '/' + date.slice(5, 7);
const visible = () => document.visibilityState !== 'hidden';
const hourLabel = (hour: number) => String(hour).padStart(2, '0') + ':00';
const amount = (n: number | null) => n === null ? '—' : count.format(n);

function useStatistics(days: number, refreshKey: number) {
  const [result, setResult] = useState<Result>();
  useEffect(() => {
    let active: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const refresh = async () => {
      if (stopped || !visible() || active) return;
      const request = new AbortController();
      active = request;
      const timeout = setTimeout(() => request.abort(), 8000);
      try {
        const response = await fetch('/api/stats?days=' + days, { signal: request.signal, cache: 'no-store' });
        if (stopped || !visible()) return;
        if (response.status === 401) {
          window.dispatchEvent(new Event('aero-auth-required'));
          return;
        }
        if (!response.ok) throw Error('statistics-unavailable');
        const body = await response.json();
        if (stopped || !visible()) return;
        setResult(body.disabled ? { days, status: 'disabled' } : { days, status: 'ready', data: body });
      } catch {
        if (!stopped && visible()) setResult({ days, status: 'unavailable' });
      } finally {
        clearTimeout(timeout);
        if (active === request) {
          active = undefined;
          if (!stopped && visible()) timer = setTimeout(refresh, 120_000);
        }
      }
    };
    const visibility = () => {
      clearTimeout(timer);
      if (!visible()) {
        active?.abort();
        active = undefined;
      } else void refresh();
    };
    void refresh();
    document.addEventListener('visibilitychange', visibility);
    return () => {
      stopped = true;
      clearTimeout(timer);
      active?.abort();
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [days, refreshKey]);
  return result;
}

function displayType(label: string) {
  const known = typeReference(label);
  return known ? known.join(' ') + ' (' + label + ')' : label;
}

function Totals({ data }: { data: Statistics }) {
  return <dl className="statistics-totals">
    <div><dt>Today</dt><dd>{amount(data.today)}</dd></div>
    <div><dt>This month</dt><dd>{amount(data.month)}</dd></div>
    <div><dt>All time</dt><dd>{amount(data.total)}</dd></div>
  </dl>;
}

function Rankings({ title, items, type, ascending }: {
  title: string; items?: Ranking[]; type?: boolean; ascending: boolean;
}) {
  return <section className="statistics-card">
    <h2>{title}</h2>
    {items?.length ? <table><thead><tr><th scope="col">Name</th><th scope="col">Encounters</th></tr></thead>
      <tbody>{(ascending ? [...items].reverse() : items).map(({label,count}) => (
        <tr key={label}><th scope="row">{type ? displayType(label) : label}</th><td>{amount(count)}</td></tr>
      ))}</tbody></table> : <p>No encounters in this range.</p>}
  </section>;
}

function ArtworkCoverage({ data }: { data: Statistics }) {
  const breakdown = artworkOutcomes.map(label => ({
    label, count: data.rankings.artwork?.find(row => row.label === label)?.count ?? 0,
  }));
  const total = breakdown.reduce((sum, row) => sum + row.count, 0);
  return <section className="statistics-card artwork-coverage">
    <h2>Artwork coverage</h2>
    {total ? <>
      <div className="coverage-strip" aria-hidden="true">
        {breakdown.map((row, i) => (
          <span key={row.label} className={'coverage-tone-' + i} style={{ flexGrow: row.count }} />
        ))}
      </div>
      <ul>{breakdown.map((row, i) => (
        <li key={row.label}><i className={'coverage-tone-' + i} />
          <span>{row.label}</span><strong>{amount(row.count)} · {Math.round(row.count * 100 / total)}%</strong>
        </li>
      ))}</ul>
      <p>{amount(total)} encounters in this range. Each uses the artwork selected at admission.</p>
    </> : <p>No encounters in this range.</p>}
  </section>;
}

function Highlights({ data }: { data: Statistics }) {
  const operator = data.rankings.operator?.find(x => x.label !== 'Unknown');
  const type = data.rankings.type?.find(x => x.label !== 'Unknown');
  const busiest = data.hours.reduce((best, next) => (next.count ?? 0) > (best.count ?? 0) ? next : best);
  return <section className="statistics-card statistics-highlights">
    <h2>Observation highlights</h2>
    <dl>
      <div><dt>Leading airline / operator</dt><dd>{operator?.label ?? 'Unknown'}</dd></div>
      <div><dt>Leading aircraft type</dt><dd>{type ? displayType(type.label) : 'Unknown'}</dd></div>
      <div><dt>Busiest local hour</dt><dd>{busiest.count ? hourLabel(busiest.hour) + ' · ' + amount(busiest.count) : '—'}</dd></div>
      <div><dt>Identified types / operators</dt><dd>{amount(data.diversity.type)} / {amount(data.diversity.operator)}</dd></div>
      <div><dt>Lowest barometric / geometric · all time</dt>
        <dd>{data.barometric === null ? '—' : amount(data.barometric) + ' ft'} / {data.geometric === null ? '—' : amount(data.geometric) + ' ft'}</dd>
      </div>
      <div><dt>Closest horizontal observation · all time</dt>
        <dd>{!data.closestEnabled ? 'Disabled' : data.closest
          ? data.closest.km.toFixed(2) + ' km · ' + localTime.format(new Date(data.closest.hour))
          : 'No eligible observation'}</dd>
      </div>
    </dl>
    <p>Altitude is reported altitude in feet. The horizontal record uses ground distance and displays the local hour of observation.</p>
  </section>;
}

function History({ data }: { data: Statistics }) {
  return <div className="statistics-grid">
    <section className="statistics-card">
      <h2>Daily encounters</h2>
      <table><thead><tr><th scope="col">Local date</th><th scope="col">Encounters</th><th scope="col">Sampled minutes</th></tr></thead>
        <tbody>{[...data.daily].reverse().map(day => <tr key={day.day}>
          <th scope="row">{day.day}</th><td>{amount(day.count)}</td>
          <td>{day.sampledMinutes === null ? 'No samples' : day.sampledMinutes + ' / ' + day.minutes}</td>
        </tr>)}</tbody>
      </table>
    </section>
    <section className="statistics-card">
      <h2>Local hour distribution</h2>
      <table><thead><tr><th scope="col">Hour</th><th scope="col">Encounters</th><th scope="col">Sampled minutes</th></tr></thead>
        <tbody>{data.hours.map(hour => <tr key={hour.hour}>
          <th scope="row">{hourLabel(hour.hour)}</th><td>{amount(hour.count)}</td>
          <td>{hour.sampledMinutes === null ? 'No samples' : amount(hour.sampledMinutes)}</td>
        </tr>)}</tbody>
      </table>
    </section>
  </div>;
}

function Bars({ title, ticks }: { title: string; ticks: {label:string; count:number | null}[] }) {
  const peak = Math.max(0, ...ticks.map(t => t.count ?? 0));
  const stride = Math.ceil(ticks.length / 6);
  return <section className="statistics-card statistics-chart">
    <div className="chart-heading"><h2>{title}</h2><span>Peak {amount(ticks.some(t => t.count !== null) ? peak : null)}</span></div>
    <ol className="statistics-bars" aria-label={title}>
      {ticks.map(({label,count}, i) => <li key={label} title={label + ' · ' + (count === null ? 'No samples' : amount(count) + ' encounters')}>
        <span className="statistics-bar-track"><span className={'statistics-bar' + (count === null ? ' unsampled' : '')}
          style={{'--bar-height': (100 * (count ?? 0) / Math.max(1, peak)) + '%'} as CSSProperties} /></span>
        <span className="chart-tick" aria-hidden="true">{i % stride === 0 ? label : '\u00a0'}</span>
        <span className="visually-hidden">{label} {count === null ? 'No samples' : amount(count) + ' encounters'}</span>
      </li>)}
    </ol>
  </section>;
}

function Mix({ items }: { items: Ranking[] }) {
  const total = items.reduce((sum, row) => sum + row.count, 0);
  return <section className="statistics-card statistics-mix">
    <h2>Manufacturer mix</h2>
    {total ? <ul>{items.slice(0, 5).map(item => <li key={item.label}>
      <span>{item.label}</span><strong>{amount(item.count)}</strong>
      <div className="mix-track"><div style={{width: (100 * item.count / total) + '%'}} /></div>
    </li>)}</ul> : <p>No encounters in this range.</p>}
    <img src="/aircraft/aeropane_generic_narrowbody.webp" alt="" />
  </section>;
}

function LowestRecord({ data, onClear }: { data: Statistics; onClear: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const record = data.lowest;
  return <section className="statistics-card">
    <h2>Lowest recorded overhead flight {record && !confirm && <button type="button"
      aria-label="Reset lowest overhead record" onClick={() => setConfirm(true)}>🗑</button>}</h2>
    {record ? <>
      <p>{record.flight ?? 'Unknown'} · {displayType(record.aircraft_type ?? 'Unknown')} · {record.operator ?? 'Unknown'}</p>
      <p>Approx. {Math.round(record.height_ft)} ft ({Math.round(record.height_ft * 0.3048)} m) above ground · {localTime.format(new Date(record.observed))}</p>
      <p>{record.basis === 'geometric' ? 'Geometric estimate using 50 m site elevation. Vertical reference differences can affect the result.' :
        'Pressure-altitude estimate using 50 m site elevation. Local pressure can affect the result.'}</p>
    </> : <p>No record yet</p>}
    {confirm && <form onSubmit={async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const capability = new FormData(form).get('capability');
      form.reset();
      setBusy(true);
      setError('');
      try {
        const response = await fetch('/api/stats', { method:'POST',
          headers:{'Content-Type':'application/json'}, body:JSON.stringify({capability}) });
        if (!response.ok) throw Error();
        setConfirm(false);
        onClear();
      } catch { setError('Could not clear the record. Check the owner reset key and try again.'); }
      finally { setBusy(false); }
    }}>
      <p>Clear current lowest-aircraft record?</p>
      <label>Owner reset key <input name="capability" type="password" required autoComplete="off" /></label>{' '}
      <button type="button" disabled={busy} onClick={() => { setConfirm(false); setError(''); }}>Cancel</button>{' '}
      <button disabled={busy}>Clear</button>
      {error && <p role="alert">{error}</p>}
    </form>}
  </section>;
}

export default function StatisticsPage({ view }: { view: '/stats' | '/dashboard' }) {
  const dashboard = view === '/dashboard';
  const [days, setDays] = useState(30);
  const [ascending, setAscending] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const latest = useStatistics(days, refreshKey);
  const result = latest?.days === days ? latest : undefined;
  const data = result?.status === 'ready' ? result.data : undefined;
  const hasData = data && data.startedAt;
  let notice = 'Loading statistics…';
  if (result?.status === 'disabled') notice = 'Statistics collection is disabled.';
  if (result?.status === 'unavailable') notice = 'Statistics are unavailable. This page will retry while visible.';
  if (data && !hasData) notice = data.collecting ? 'Waiting for the first aircraft display sample.' : 'Collection is paused. No samples have been recorded.';
  return <main className={'statistics-page' + (dashboard ? ' statistics-dashboard' : '')}>
    <div className="statistics-shell">
      <header className="statistics-header">
        <div><h1>{dashboard ? 'Dashboard' : 'Statistics'}</h1><p>Aircraft encounters · Europe/London</p></div>
        <DisplayNavigation current={view} />
      </header>
      {data?.lowestEnabled && <LowestRecord data={data} onClear={() => setRefreshKey(n => n+1)} />}
      {hasData && <Totals data={data} />}
      {latest?.status === 'ready' && latest.data.startedAt && (
        <div className="statistics-toolbar">
          <label>History <select value={days} onChange={event => setDays(Number(event.target.value))}>
            <option value={1}>Today</option><option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option><option value={90}>Last 90 days</option>
          </select></label>
          {!dashboard && <label>Ranking order <select value={ascending ? 'asc' : 'desc'}
            onChange={event => setAscending(event.target.value === 'asc')}>
            <option value="desc">Most encounters</option><option value="asc">Fewest encounters</option>
          </select></label>}
        </div>
      )}
      {!hasData ? <p className="statistics-notice" role="status">{notice}</p> : <>
        <p className="statistics-context">
          {data.collecting ? 'Last sample ' : 'Collection paused · last sample '}
          {data.lastSnapshot ? localTime.format(new Date(data.lastSnapshot)) : 'unknown'}.
          Totals start {localTime.format(new Date(hasData))}.
        </p>
        {dashboard ? <>
          <div className="statistics-grid">
            <Bars title="Daily trend" ticks={data.daily.map(d => ({label:dayLabel(d.day),count:d.count}))} />
            <Bars title="Hourly traffic" ticks={data.hours.map(h => ({label:hourLabel(h.hour),count:h.count}))} />
            <Mix items={data.rankings.manufacturer ?? []} />
            <ArtworkCoverage data={data} />
          </div>
          <Highlights data={data} />
        </> : <>
          <div className="statistics-grid"><Highlights data={data} /><ArtworkCoverage data={data} /></div>
          <div className="statistics-grid statistics-rankings">
            <Rankings title="Airlines / operators" items={data.rankings.operator} ascending={ascending} />
            <Rankings title="Aircraft types" items={data.rankings.type} type ascending={ascending} />
            <Rankings title="Manufacturers" items={data.rankings.manufacturer} ascending={ascending} />
          </div>
          <History data={data} />
        </>}
        <p className="statistics-context">
          One encounter per aircraft in a rolling 60-minute admission window within 15 km. The aircraft display
          supplies samples while active. Totals cover sampled activity only. A dash marks an unsampled period
          or missing value. Zero encounters can occur in a sampled period.
        </p>
      </>}
      <p className="statistics-credit">Aircraft data <a href="https://adsb.fi/">adsb.fi</a></p>
    </div>
  </main>;
}
