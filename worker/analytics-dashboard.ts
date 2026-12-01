import { createHash, timingSafeEqual } from 'node:crypto'

type DailyRow = { day: string; browsers: number; total: number }
type EventRow = { event: string; path: string; drill: string; source: string; action: string; total: number }
type ModuleRow = { drill: string; event: string; startMode: string; total: number; attempts: number }
type UserRow = { drill: string; users: number }
type DurationRow = { drill: string; seconds: number; total: number }
type ReturnRow = { firstSeen: string; returnDay: string; users: number }
type AudienceRow = { label: string; users: number; views: number }
type PricingRow = { event: string; action: string; total: number; users: number }

/** SHA-256 of UTF-8 `admin:<password>`; plaintext lives only in git-ignored local docs. */
const ADMIN_CREDENTIAL_DIGEST = Buffer.from('2fe756636960ebca0f133d1a407caa07775632eab78c7bb42dc6d17a756e02be', 'hex')

const headers = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
}

const trainingEvents = "'diagnostic_start', 'diagnostic_complete', 'drill_start', 'drill_complete', 'next_round_start', 'exam_start', 'exam_complete', 'exam_timeout'"
const sourceLabels = new Map([
  ['search', 'Search'], ['social', 'Social'], ['referral', 'Other referral'], ['direct_unknown', 'Direct / unknown'],
])
const conversionPages = new Set([
  '/criticall-test', '/911-dispatcher-assessment-test', '/dispatcher-typing-test', '/data-entry-practice-test',
  '/memory-recall-test', '/criticall-multitasking-test', '/audio-data-entry-practice', '/exam',
])
const labels = new Map(Object.entries({
  criticall: 'CritiCall practice test',
  '/911-dispatcher-assessment-test': 'Pressure assessment',
  '/assessment': 'Pressure assessment',
  typing: 'Typing', entry: 'Data entry', memory: 'Memory recall', audio: 'Audio data entry',
  summary: 'Call summary', pressure: 'Multitasking', simulation: 'Full simulation', exam: 'Timed exam',
  assessment: 'Pressure assessment',
}))

function escapeHtml(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

function authorize(request: Request) {
  const credentials = request.headers.get('Authorization')?.match(/^Basic ([A-Za-z0-9+/=]+)$/i)?.[1]
  if (!credentials) return false

  try {
    const actual = createHash('sha256').update(atob(credentials), 'utf8').digest()
    return timingSafeEqual(actual, ADMIN_CREDENTIAL_DIGEST)
  } catch {
    return false
  }
}

function conversionTables(events: EventRow[]) {
  const entries = new Map<string, { path: string; source: string; count: number }>()
  const funnels = new Map<string, { views: number; starts: number; completes: number; timeouts: number }>()
  const resultActions = new Map<string, { practice: number; progress: number; retry: number }>()

  for (const { event, path, source, action, total } of events) {
    const count = Number(total)
    const sourceName = sourceLabels.get(source)
    if (event === 'visit_entry' && sourceName) {
      const key = `${path}:${source}`
      const entry = entries.get(key) ?? { path, source: sourceName, count: 0 }
      entry.count += count
      entries.set(key, entry)
    }
    if (event === 'result_action' && (action === 'practice' || action === 'progress' || action === 'retry')) {
      const counts = resultActions.get(path) ?? { practice: 0, progress: 0, retry: 0 }
      counts[action] += count
      resultActions.set(path, counts)
    }
    if (!conversionPages.has(path)) continue
    const counts = funnels.get(path) ?? { views: 0, starts: 0, completes: 0, timeouts: 0 }
    if (event === 'page_view') counts.views += count
    if (event === 'diagnostic_start' || event === 'drill_start' || event === 'exam_start') counts.starts += count
    if (event === 'diagnostic_complete' || event === 'drill_complete' || event === 'exam_complete') counts.completes += count
    if (event === 'exam_timeout') counts.timeouts += count
    funnels.set(path, counts)
  }

  const table = (columns: string[], rows: string, empty: string) => rows
    ? `<table><thead><tr>${columns.map((column) => `<th scope="col">${column}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`
    : `<p>${empty}</p>`
  const row = (label: string, ...cells: (string | number)[]) => `<tr><th scope="row">${escapeHtml(label)}</th>${cells.map((cell) => `<td>${escapeHtml(String(cell))}</td>`).join('')}</tr>`
  const entryRows = [...entries.values()].sort((a, b) => b.count - a.count).map(({ path, source, count }) => row(path, source, count)).join('')
  const funnelRows = [...funnels].sort(([, a], [, b]) => b.views - a.views).map(([path, counts]) => row(path, counts.views, counts.starts, counts.completes, counts.timeouts)).join('')
  const actionRows = [...resultActions].sort(([a], [b]) => a.localeCompare(b)).map(([path, counts]) => row(path, counts.practice, counts.progress, counts.retry)).join('')

  return `<section aria-labelledby="conversion"><h2 id="conversion">Practice funnel by page</h2>${table(['Page', 'Views', 'Starts', 'Completions', 'Timed out'], funnelRows, 'No practice page activity recorded in this range.')}<p>These are event totals. One browser may start or complete more than one attempt. Older exam completions can include timeouts.</p></section>
<section aria-labelledby="result-actions"><h2 id="result-actions">After seeing results</h2>${table(['Result page', 'Practice next', 'View progress', 'Try again'], actionRows, 'No result actions recorded in this range.')}</section>
<section aria-labelledby="sources"><h2 id="sources">First page and traffic source</h2>${table(['Entry page', 'Source', 'Entries'], entryRows, 'No entry sources recorded in this range.')}<p>Source is inferred from the browser referrer when available. Internal navigation is excluded from this report.</p></section>`
}

function drillName(drill: string) {
  return labels.get(drill) ?? (drill || 'Unspecified')
}

function rate(finished: number, started: number) {
  return started > 0 ? `${Math.round((finished / started) * 100)}%` : '—'
}

function usageSections(modules: ModuleRow[], users: UserRow[], durations: DurationRow[], returns: ReturnRow[], dates: string[], countries: AudienceRow[], devices: AudienceRow[], pricing: PricingRow[]) {
  const usage = new Map<string, { buttonStarts: number; autoStarts: number; nextRounds: number; startedAttempts: number; finishedAttempts: number; diagnosticAttempts: number }>()
  for (const row of modules) {
    const name = drillName(row.drill)
    const item = usage.get(name) ?? { buttonStarts: 0, autoStarts: 0, nextRounds: 0, startedAttempts: 0, finishedAttempts: 0, diagnosticAttempts: 0 }
    const total = Number(row.total)
    const attempts = Number(row.attempts)
    if (row.event === 'drill_start' && row.startMode === 'auto') item.autoStarts += total
    else if (row.event === 'drill_start' || row.event === 'diagnostic_start' || row.event === 'exam_start') item.buttonStarts += total
    if (row.event === 'next_round_start') item.nextRounds += total
    if (row.event === 'drill_start' || row.event === 'diagnostic_start' || row.event === 'exam_start') item.startedAttempts += attempts
    if (row.event === 'drill_complete' || row.event === 'exam_complete' || row.event === 'exam_timeout') item.finishedAttempts += attempts
    if (row.event === 'diagnostic_complete') item.diagnosticAttempts += attempts
    usage.set(name, item)
  }
  const people = new Map(users.map((row) => [drillName(row.drill), Number(row.users)]))
  const seconds = new Map(durations.map((row) => [drillName(row.drill), Number(row.seconds)]))
  const names = new Set([...usage.keys(), ...people.keys()])
  const moduleRows = [...names].sort((a, b) => (people.get(b) ?? 0) - (people.get(a) ?? 0) || (usage.get(b)?.buttonStarts ?? 0) - (usage.get(a)?.buttonStarts ?? 0)).map((name) => {
    const item = usage.get(name) ?? { buttonStarts: 0, autoStarts: 0, nextRounds: 0, startedAttempts: 0, finishedAttempts: 0, diagnosticAttempts: 0 }
    const finished = item.finishedAttempts || item.diagnosticAttempts
    const average = seconds.get(name)
    return `<tr><th scope="row">${escapeHtml(name)}</th><td>${people.get(name) ?? 0}</td><td>${item.buttonStarts}</td><td>${item.autoStarts}</td><td>${item.nextRounds}</td><td>${item.startedAttempts}</td><td>${finished}</td><td>${rate(finished, item.startedAttempts)}</td><td>${average ? Math.round(average) : '—'}</td></tr>`
  }).join('')

  const today = dates.at(-1) ?? ''
  const cohorts = new Map<string, { d0: number; d1: number; d3: number; d7: number }>()
  for (const row of returns) {
    if (!dates.includes(row.firstSeen)) continue
    const item = cohorts.get(row.firstSeen) ?? { d0: 0, d1: 0, d3: 0, d7: 0 }
    if (row.returnDay === 'd0' || row.returnDay === 'd1' || row.returnDay === 'd3' || row.returnDay === 'd7') item[row.returnDay] += Number(row.users)
    cohorts.set(row.firstSeen, item)
  }
  const checkpoint = (firstSeen: string, days: number, value: number) => {
    const due = new Date(Date.parse(`${firstSeen}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
    return due > today ? '—' : String(value)
  }
  const returnRows = [...cohorts].sort(([a], [b]) => b.localeCompare(a)).map(([day, item]) =>
    `<tr><th scope="row">${escapeHtml(day)}</th><td>${item.d0}</td><td>${checkpoint(day, 1, item.d1)}</td><td>${checkpoint(day, 3, item.d3)}</td><td>${checkpoint(day, 7, item.d7)}</td></tr>`).join('')
  const countryRows = [...countries].sort((a, b) => Number(b.users) - Number(a.users)).slice(0, 12).map((row) => `<tr><th scope="row">${escapeHtml(row.label)}</th><td>${Number(row.users)}</td><td>${Number(row.views)}</td></tr>`).join('')
  const deviceRows = devices.map((row) => `<tr><th scope="row">${escapeHtml(row.label)}</th><td>${Number(row.users)}</td><td>${Number(row.views)}</td></tr>`).join('')
  const pricingView = pricing.find((row) => row.event === 'pricing_view')
  const pricingClicks = pricing.filter((row) => row.event === 'pricing_click')
  const clickText = pricingClicks.map((row) => `${row.action === 'diagnostic' ? 'Free diagnostic' : 'Training mode'}: ${Number(row.total)} clicks, ${Number(row.users)} people`).join(' · ') || 'No clicks yet'

  return `<section aria-labelledby="people"><h2 id="people">People, not just attempts</h2>${moduleRows ? `<table><thead><tr><th scope="col">Module</th><th scope="col">People</th><th scope="col">Button starts</th><th scope="col">Auto starts</th><th scope="col">Chose another round</th><th scope="col">Started attempts</th><th scope="col">Finished attempts</th><th scope="col">Finish rate</th><th scope="col">Avg seconds</th></tr></thead><tbody>${moduleRows}</tbody></table>` : '<p>No identified practice yet in this range.</p>'}<p>People are distinct browsers with a stable random id. One person training 100 times still counts as one person. Opening Training Mode starts a round by itself; those automatic starts are not counted as people. People are browsers that pressed start, chose another round, or finished. Finish rate compares finished attempt ids with started attempt ids. Older events have no stable id, so this table starts at this rollout.</p></section>
<section aria-labelledby="returns"><h2 id="returns">Came back later</h2>${returnRows ? `<table><thead><tr><th scope="col">First seen</th><th scope="col">People</th><th scope="col">Next day</th><th scope="col">Day 3</th><th scope="col">Day 7</th></tr></thead><tbody>${returnRows}</tbody></table>` : '<p>No first visits with a stable id in this range.</p>'}<p>A dash means that checkpoint has not arrived yet. Clearing site data makes the same person look new.</p></section>
<section aria-labelledby="pricing"><h2 id="pricing">Free beta pricing block</h2><p>There is no paid checkout yet. This counts how many people reached the free pricing block and clicked one of its buttons.</p><p>Seen by ${Number(pricingView?.users ?? 0)} people (${Number(pricingView?.total ?? 0)} views). ${escapeHtml(clickText)}.</p></section>
<section aria-labelledby="audience"><h2 id="audience">Country and device</h2><div>${countryRows ? `<table><thead><tr><th scope="col">Country</th><th scope="col">People</th><th scope="col">Page views</th></tr></thead><tbody>${countryRows}</tbody></table>` : '<p>No country data yet.</p>'}${deviceRows ? `<table><thead><tr><th scope="col">Device</th><th scope="col">People</th><th scope="col">Page views</th></tr></thead><tbody>${deviceRows}</tbody></table>` : ''}</div><p>Country comes from the network connection. Device is only phone, tablet, or computer. A person using two devices is counted in each.</p></section>`
}

function renderDashboard(days: number, dates: string[], visits: DailyRow[], active: DailyRow[], events: EventRow[], peopleByDay: DailyRow[], detail: string) {
  const daily = dates.map((day) => ({
    day,
    visits: Number(visits.find((row) => row.day === day)?.browsers ?? 0),
    views: Number(visits.find((row) => row.day === day)?.total ?? 0),
    active: Number(active.find((row) => row.day === day)?.browsers ?? 0),
    people: Number(peopleByDay.find((row) => row.day === day)?.browsers ?? 0),
  }))
  const today = daily.at(-1)!
  const peak = Math.max(1, ...daily.flatMap((row) => [row.visits, row.active, row.people]))
  const pageRows: EventRow[] = []
  const features = new Map<string, { started: number; completed: number; repeated: number }>()
  let pdfClicks = 0
  let typingClicks = 0
  let calculations = 0

  for (const row of events) {
    if (row.event === 'visit_entry' || row.event === 'result_action' || row.event === 'exam_timeout') continue
    const count = Number(row.total)
    if (row.event === 'page_view') { pageRows.push(row); continue }
    if (row.event === 'pdf_download_click') { pdfClicks += count; continue }
    if (row.event === 'wpm_typing_test_click') { typingClicks += count; continue }
    if (row.event === 'wpm_calculation') { calculations += count; continue }

    const key = row.drill || row.path
    const name = labels.get(key) ?? key
    const counts = features.get(name) ?? { started: 0, completed: 0, repeated: 0 }
    if (row.event.endsWith('_complete')) counts.completed += count
    else if (row.event === 'next_round_start') counts.repeated += count
    else counts.started += count
    features.set(name, counts)
  }

  const pages = pageRows.sort((a, b) => b.total - a.total).map((row) =>
    `<tr><th scope="row">${escapeHtml(row.path)}</th><td>${Number(row.total)}</td></tr>`).join('')
  const drills = [...features].sort(([, a], [, b]) => b.started - a.started || b.completed - a.completed)
    .map(([name, counts]) => `<tr><th scope="row">${escapeHtml(name)}</th><td>${counts.started}</td><td>${counts.completed}</td><td>${counts.repeated}</td></tr>`).join('')
  const chart = daily.map((row) => `<tr><th scope="row">${row.day}</th><td><meter min="0" max="${peak}" value="${row.people}" aria-label="Distinct people"></meter> ${row.people}</td><td><meter min="0" max="${peak}" value="${row.visits}" aria-label="Visiting browsers"></meter> ${row.visits}</td><td><meter min="0" max="${peak}" value="${row.active}" aria-label="Training browsers"></meter> ${row.active}</td><td>${row.views}</td></tr>`).reverse().join('')

  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Usage analytics | DispatchReady</title>
<style>
  :root{font:16px/1.5 system-ui,sans-serif;color:#17233c;background:#f4f6fb}body{margin:0}main{max-width:68rem;margin:auto;padding:2rem 1rem 4rem}
  h1{font-size:clamp(2rem,5vw,2.8rem);margin:.2rem 0}h2{font-size:1.2rem;margin:0 0 .75rem}p{margin:.25rem 0;color:#475569}
  header{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:1rem;margin-bottom:1.5rem}
  nav{display:flex;gap:.5rem}nav a{padding:.4rem .7rem;border-radius:.4rem;color:#1e40af}nav [aria-current]{background:#e0e9ff;font-weight:700}
  section{background:#fff;border:1px solid #dbe2ed;border-radius:.7rem;padding:1rem;margin:1rem 0;overflow:auto}
  dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(9rem,1fr));gap:1rem;margin:.5rem 0}dt{color:#475569}dd{font-size:1.7rem;font-weight:700;margin:0}
  table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}th,td{text-align:right;padding:.5rem;border-bottom:1px solid #e4e9f1}th:first-child{text-align:left;overflow-wrap:anywhere}thead{background:#f4f6fb}tbody th{font-weight:500}meter{width:clamp(1rem,12vw,8rem);vertical-align:middle}
</style>
<main><header><div><h1>Usage analytics</h1><p>DispatchReady · UTC · Today is in progress</p></div>
<nav aria-label="Date range"><a href="?days=1"${days === 1 ? ' aria-current="page"' : ''}>Today</a><a href="?days=7"${days === 7 ? ' aria-current="page"' : ''}>7 days</a><a href="?days=28"${days === 28 ? ' aria-current="page"' : ''}>28 days</a></nav></header>
<section aria-labelledby="today"><h2 id="today">Today</h2><dl><div><dt>Distinct people</dt><dd>${today.people}</dd></div><div><dt>Visiting browsers</dt><dd>${today.visits}</dd></div><div><dt>Training browsers</dt><dd>${today.active}</dd></div><div><dt>Page views</dt><dd>${today.views}</dd></div></dl></section>
<section aria-labelledby="daily"><h2 id="daily">Daily usage</h2><table><thead><tr><th scope="col">Date</th><th scope="col">Distinct people</th><th scope="col">Visiting browsers</th><th scope="col">Training browsers</th><th scope="col">Page views</th></tr></thead><tbody>${chart}</tbody></table></section>
${detail}
${conversionTables(events)}
<section aria-labelledby="training"><h2 id="training">Training activity</h2>${drills ? `<table><thead><tr><th scope="col">Activity</th><th scope="col">Started</th><th scope="col">Completed</th><th scope="col">Next round</th></tr></thead><tbody>${drills}</tbody></table>` : '<p>No training events recorded in this range.</p>'}<p>Start counts include rounds shown automatically in Training Mode.</p></section>
<section aria-labelledby="pages"><h2 id="pages">Page views</h2>${pages ? `<table><thead><tr><th scope="col">Page</th><th scope="col">Views</th></tr></thead><tbody>${pages}</tbody></table>` : '<p>No page views recorded in this range.</p>'}<p>PDF download clicks: ${pdfClicks} · WPM calculations: ${calculations} · WPM calculator to typing test clicks: ${typingClicks}</p></section>
<p>Distinct people use one random id that stays in the browser until site data is cleared. Visiting browsers still use the older id that changes each UTC day. Browsers without local storage are omitted from both. New people, attempt, and return counts begin at this rollout. Cloudflare may sample events.</p>
</main></html>`
}

export async function analyticsDashboard(request: Request, env: Env) {
  if (!authorize(request)) {
    return new Response('Sign in to view usage analytics.', { status: 401, headers: { ...headers, 'WWW-Authenticate': 'Basic realm="DispatchReady analytics", charset="UTF-8"' } })
  }
  if (request.method !== 'GET') return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET' } })

  const rangeParam = new URL(request.url).searchParams.get('days')
  const days = rangeParam === '1' ? 1 : rangeParam === '28' ? 28 : 7
  const now = Date.now()
  const dates = Array.from({ length: days }, (_, index) => new Date(now - (days - index - 1) * 86_400_000).toISOString().slice(0, 10))
  const params = { start: `${dates[0]}T00:00:00Z` }
  const range = 'FROM events.analyticsEngine.dispatchready_funnel WHERE timestamp >= $start'
  const date = "formatDateTime(timestamp, '%Y-%m-%d', 'Etc/UTC')"
  const dailyColumns = `${date} AS day, count(DISTINCT blob5) - if(countIf(blob5 = '') > 0, 1, 0) AS browsers, count(*) AS total`

  try {
    const distinctAttempts = "count(DISTINCT blob10) - if(countIf(blob10 = '') > 0, 1, 0)"
  const [visits, active, events, peopleByDay, modules, moduleUsers, durations, returns, countries, devices, pricing] = await Promise.all([
      env.ANALYTICS_SQL.query<DailyRow>({ query: `SELECT ${dailyColumns} ${range} AND blob1 = 'page_view' GROUP BY day`, params }),
      env.ANALYTICS_SQL.query<DailyRow>({ query: `SELECT ${dailyColumns} ${range} AND blob1 IN (${trainingEvents}) AND blob5 != '' AND (blob1 != 'drill_start' OR blob2 != '/train') GROUP BY day`, params }),
      env.ANALYTICS_SQL.query<EventRow>({ query: `SELECT blob1 AS event, blob2 AS path, blob3 AS drill, blob6 AS source, blob7 AS action, count(*) AS total ${range} AND blob1 IN (${trainingEvents}, 'page_view', 'visit_entry', 'result_action', 'pdf_download_click', 'wpm_calculation', 'wpm_typing_test_click') GROUP BY event, path, drill, source, action`, params }),
      env.ANALYTICS_SQL.query<DailyRow>({ query: `SELECT ${date} AS day, count(DISTINCT blob8) - if(countIf(blob8 = '') > 0, 1, 0) AS browsers, count(*) AS total ${range} AND blob1 = 'page_view' AND blob8 != '' GROUP BY day`, params }),
      env.ANALYTICS_SQL.query<ModuleRow>({ query: `SELECT blob3 AS drill, blob1 AS event, blob11 AS startMode, count(*) AS total, ${distinctAttempts} AS attempts ${range} AND blob1 IN (${trainingEvents}) GROUP BY drill, event, startMode`, params }),
      env.ANALYTICS_SQL.query<UserRow>({ query: `SELECT blob3 AS drill, count(DISTINCT blob8) AS users ${range} AND blob8 != '' AND blob3 != '' AND (blob1 IN ('drill_complete', 'diagnostic_complete', 'exam_complete', 'exam_timeout', 'next_round_start', 'diagnostic_start', 'exam_start') OR (blob1 = 'drill_start' AND blob11 = 'manual')) GROUP BY drill`, params }),
      env.ANALYTICS_SQL.query<DurationRow>({ query: `SELECT blob3 AS drill, avg(double2) AS seconds, count(*) AS total ${range} AND blob1 IN ('drill_complete', 'diagnostic_complete', 'exam_complete') AND double2 > 0 GROUP BY drill`, params }),
      env.ANALYTICS_SQL.query<ReturnRow>({ query: `SELECT blob12 AS firstSeen, blob13 AS returnDay, count(DISTINCT blob8) AS users ${range} AND blob1 = 'page_view' AND blob12 != '' AND blob13 IN ('d0', 'd1', 'd3', 'd7') GROUP BY firstSeen, returnDay`, params }),
      env.ANALYTICS_SQL.query<AudienceRow>({ query: `SELECT blob14 AS label, count(DISTINCT blob8) AS users, count(*) AS views ${range} AND blob1 = 'page_view' AND blob14 != '' AND blob8 != '' GROUP BY label`, params }),
      env.ANALYTICS_SQL.query<AudienceRow>({ query: `SELECT blob15 AS label, count(DISTINCT blob8) AS users, count(*) AS views ${range} AND blob1 = 'page_view' AND blob15 != '' AND blob8 != '' GROUP BY label`, params }),
      env.ANALYTICS_SQL.query<PricingRow>({ query: `SELECT blob1 AS event, blob7 AS action, count(*) AS total, count(DISTINCT blob8) AS users ${range} AND blob1 IN ('pricing_view', 'pricing_click') GROUP BY event, action`, params }),
    ])
    const detail = usageSections(modules.data, moduleUsers.data, durations.data, returns.data, dates, countries.data, devices.data, pricing.data)
    return new Response(renderDashboard(days, dates, visits.data, active.data, events.data, peopleByDay.data, detail), { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } })
  } catch (error) {
    console.error('Analytics dashboard query failed', error instanceof Error ? error.message : 'Unknown error')
    return new Response('Usage analytics is temporarily unavailable.', { status: 502, headers })
  }
}
