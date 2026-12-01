'use client'

export type FunnelEvent =
  | 'page_view'
  | 'visit_entry'
  | 'result_action'
  | 'pdf_download_click'
  | 'diagnostic_start'
  | 'diagnostic_complete'
  | 'drill_start'
  | 'drill_complete'
  | 'next_round_start'
  | 'exam_start'
  | 'exam_complete'
  | 'exam_timeout'
  | 'progress_view'
  | 'wpm_calculator_view'
  | 'wpm_calculation'
  | 'wpm_typing_test_click'
  | 'pricing_view'
  | 'pricing_click'

type FunnelProperties = {
  drill?: string
  difficulty?: string
  source?: 'search' | 'social' | 'referral' | 'direct_unknown'
  action?: 'practice' | 'progress' | 'retry' | 'diagnostic' | 'training'
  startMode?: 'manual' | 'auto'
}

const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const attemptKey = 'dispatchready.attempt'
const startEvents = new Set<FunnelEvent>(['drill_start', 'diagnostic_start', 'exam_start'])
const endEvents = new Set<FunnelEvent>(['drill_complete', 'diagnostic_complete', 'exam_complete', 'exam_timeout'])

function randomId() {
  return window.crypto.randomUUID()
}

function storedId(storage: Storage, key: string) {
  const current = storage.getItem(key)
  if (current && uuidPattern.test(current)) return current
  const created = randomId()
  storage.setItem(key, created)
  return created
}

function utcDay(date = new Date()) {
  return date.toISOString().slice(0, 10)
}

function returnOffset(firstSeen: string, today: string) {
  const elapsed = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${firstSeen}T00:00:00Z`)) / 86_400_000)
  if (elapsed === 0) return 'd0'
  if (elapsed === 1) return 'd1'
  if (elapsed === 3) return 'd3'
  if (elapsed === 7) return 'd7'
  return 'dx'
}

function visitorRecord() {
  const today = utcDay()
  const visitor = storedId(window.localStorage, 'dispatchready.visitor')
  const sinceKey = 'dispatchready.visitor-since'
  const storedSince = window.localStorage.getItem(sinceKey)
  const firstSeen = storedSince && /^\d{4}-\d{2}-\d{2}$/.test(storedSince) ? storedSince : today
  if (firstSeen !== storedSince) window.localStorage.setItem(sinceKey, firstSeen)
  return { visitor, firstSeen, returnDay: returnOffset(firstSeen, today) }
}

function attemptIdentity(event: FunnelEvent, drill = '') {
  const key = drill || (event.startsWith('diagnostic') ? 'diagnostic' : event.startsWith('exam') ? 'exam' : '')
  if (startEvents.has(event)) {
    const attempt = { id: randomId(), key, startedAt: Date.now() }
    window.sessionStorage.setItem(attemptKey, JSON.stringify(attempt))
    return { attempt: attempt.id, duration: 0 }
  }
  if (!endEvents.has(event)) return { attempt: '', duration: 0 }

  try {
    const stored = JSON.parse(window.sessionStorage.getItem(attemptKey) ?? '') as { id?: string; key?: string; startedAt?: number }
    if (!stored.id || !uuidPattern.test(stored.id) || (key && stored.key !== key)) return { attempt: '', duration: 0 }
    const duration = typeof stored.startedAt === 'number' ? Math.min(7200, Math.max(1, Math.round((Date.now() - stored.startedAt) / 1000))) : 0
    return { attempt: stored.id, duration }
  } catch {
    return { attempt: '', duration: 0 }
  }
}

function dailyBrowser() {
  try {
    const day = new Date().toISOString().slice(0, 10)
    const key = 'dispatchready.analytics-day'
    const stored = window.localStorage.getItem(key)
    if (stored?.startsWith(`${day}:`)) return stored.slice(day.length + 1)

    const browser = window.crypto.randomUUID()
    window.localStorage.setItem(key, `${day}:${browser}`)
    return browser
  } catch {
    return undefined
  }
}

export function trackFunnelEvent(event: FunnelEvent, properties: FunnelProperties = {}) {
  if (typeof window === 'undefined' || process.env.NODE_ENV !== 'production') return

  let visitor = ''
  let session = ''
  let firstSeen = ''
  let returnDay = ''
  let attempt = { attempt: '', duration: 0 }
  try {
    const identity = visitorRecord()
    visitor = identity.visitor
    firstSeen = identity.firstSeen
    returnDay = identity.returnDay
    session = storedId(window.sessionStorage, 'dispatchready.session')
    attempt = attemptIdentity(event, properties.drill)
  } catch {
    visitor = ''
  }
  const starting = startEvents.has(event) || event === 'next_round_start'
  const body = JSON.stringify({
    event,
    path: window.location.pathname,
    browser: dailyBrowser(),
    visitor,
    session,
    attempt: attempt.attempt,
    duration: attempt.duration,
    firstSeen,
    returnDay,
    startMode: properties.startMode ?? (starting ? 'manual' : ''),
    drill: properties.drill,
    difficulty: properties.difficulty,
    source: properties.source,
    action: properties.action,
  })

  if (navigator.sendBeacon?.('/api/events', new Blob([body], { type: 'application/json' }))) return

  void fetch('/api/events', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
    keepalive: true,
  }).catch(() => {})
}
