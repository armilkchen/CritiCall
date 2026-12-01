'use client'

import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { ArrowRight, BellRing, Brain, Check, FileText, Headphones, Keyboard, Play, Volume2 } from 'lucide-react'
import Link from 'next/link'
import { trackFunnelEvent } from '@/lib/analytics'
import { saveDrillResult, type DrillType } from '@/lib/progress'
import { speakEnglish } from '@/lib/english-speech'
import {
  generateCallSummaryScenario,
  generateDataEntryScenario,
  generateMemoryCode,
  generatePressureScenario,
  generateTypingPassage,
  generateCopyEntryRound,
  copyEntryFields,
  copyEntryInstruction,
  copyEntryLabels,
  scoreCopyEntry,
  recordToAudioScript,
  difficultySettings,
  type CallSummaryScenario,
  type DispatchService,
  type CopyEntryField,
  type CopyEntryRecord,
  type RecordFields,
  type TrainingDifficulty,
} from '@/lib/generators/dispatcher-drills'

type TrainingDrill = Exclude<DrillType, 'simulation' | 'exam' | 'criticall'>
type Drill = TrainingDrill | 'simulation'
type Fields = RecordFields
type SimulationStage = 'intro' | 'entry' | 'memory-show' | 'memory-answer' | 'audio' | 'summary' | 'pressure' | 'result'

const emptyFields = (): Fields => ({ name: '', address: '', phone: '', plate: '' })
const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '')
const services: DispatchService[] = ['Police', 'Fire', 'EMS', 'Utility']

const drillInfo: Record<TrainingDrill, { label: string; detail: string; icon: typeof Keyboard }> = {
  entry: { label: 'Data Entry', detail: 'Full record · named fields only', icon: Keyboard },
  typing: { label: 'Typing Accuracy', detail: '60 seconds · WPM and precision', icon: Keyboard },
  memory: { label: 'Memory Recall', detail: 'Brief visual recall', icon: Brain },
  audio: { label: 'Audio Data Entry', detail: 'Listen for exact details', icon: Headphones },
  summary: { label: 'Call Summary', detail: 'Extract essential facts', icon: FileText },
  pressure: { label: 'Pressure Drill', detail: 'Interrupted data entry', icon: BellRing },
}

function fieldScore(answer: Fields, response: Fields) {
  return Math.round((Object.keys(answer) as Array<keyof Fields>).reduce((total, key) => total + Number(normalize(answer[key]) === normalize(response[key])), 0) * 25)
}

function summaryScore(scenario: CallSummaryScenario, response: string) {
  const answer = normalize(response)
  return Math.round(scenario.facts.reduce((total, fact) => total + Number(fact.keywords.every((keyword) => answer.includes(normalize(keyword)))), 0) * (100 / scenario.facts.length))
}

export function TrainingExperience({ mode = 'training' }: { mode?: 'training' | 'exam' }) {
  const examMode = mode === 'exam'
  const [drill, setDrill] = useState<Drill>(examMode ? 'simulation' : 'entry')
  const [round, setRound] = useState(0)
  const [mounted, setMounted] = useState(false)
  const [difficulty, setDifficulty] = useState<TrainingDifficulty>('normal')
  const current = examMode ? { label: 'Timed Practice Exam', detail: '20 minutes · five mixed skills' } : drillInfo[drill as TrainingDrill]

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!examMode) {
        const requestedDrill = new URLSearchParams(window.location.search).get('drill')
        if (requestedDrill && requestedDrill in drillInfo) setDrill(requestedDrill as TrainingDrill)
      }
      setMounted(true)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [examMode])

  useEffect(() => {
    if (!mounted || examMode) return
    trackFunnelEvent('drill_start', { drill, difficulty, startMode: 'auto' })
  }, [difficulty, drill, examMode, mounted, round])

  function nextRound() {
    if (examMode) trackFunnelEvent('result_action', { action: 'retry' })
    trackFunnelEvent('next_round_start', { drill: examMode ? 'exam' : drill, difficulty })
    setRound((value) => value + 1)
  }
  function selectDrill(next: TrainingDrill) { setDrill(next); setRound((value) => value + 1) }
  function selectDifficulty(next: TrainingDifficulty) { setDifficulty(next); setRound((value) => value + 1) }

  return <main className="min-h-screen bg-[#f4f6f8] text-slate-950"><div className={`mx-auto gap-6 px-4 py-7 sm:px-6 lg:py-10 ${examMode ? 'max-w-4xl' : 'grid max-w-6xl lg:grid-cols-[250px_1fr]'}`}>{!examMode && <aside className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm lg:h-fit"><p className="px-3 pb-3 pt-2 font-mono text-[.65rem] font-semibold uppercase tracking-[.16em] text-slate-500">Training library</p><div className="space-y-1">{(Object.keys(drillInfo) as TrainingDrill[]).map((key) => { const item = drillInfo[key]; const Icon = item.icon; return <button type="button" key={key} onClick={() => selectDrill(key)} className={`flex w-full items-start gap-3 rounded-lg px-3 py-3 text-left transition ${drill === key ? 'bg-slate-950 text-white' : 'text-slate-700 hover:bg-slate-100'}`}><Icon className={`mt-0.5 size-4 shrink-0 ${drill === key ? 'text-blue-300' : 'text-blue-700'}`} /><span><span className="block text-sm font-semibold">{item.label}</span><span className={`mt-0.5 block text-xs leading-relaxed ${drill === key ? 'text-slate-400' : 'text-slate-500'}`}>{item.detail}</span></span></button> })}</div><div className="mx-3 mt-5 border-t border-slate-200 pt-4">{drill === 'entry' ? <p className="pt-4 text-xs leading-relaxed text-slate-500">Data entry is one level. Each round is a full record, and the instruction names the only fields to fill.</p> : <><p className="pt-4 font-mono text-[.65rem] font-semibold uppercase tracking-[.16em] text-slate-500">Difficulty</p><div className="mt-2 grid grid-cols-3 gap-1">{(Object.keys(difficultySettings) as TrainingDifficulty[]).map((level) => <button key={level} type="button" onClick={() => selectDifficulty(level)} className={`h-9 rounded-md text-xs font-semibold transition ${difficulty === level ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{difficultySettings[level].label}</button>)}</div></>}<Link href="/exam" className="mt-4 block rounded-md border border-blue-200 bg-blue-50 p-3 text-xs leading-relaxed text-blue-950 transition hover:bg-blue-100"><strong className="block">Ready for a timed run?</strong> Open Exam Mode for one continuous mixed-skill session.</Link><p className="mt-4 text-xs leading-relaxed text-slate-500">Every round is generated for this session and saved in this browser. Results are practice metrics, not official scores.</p></div></aside>}<section className="min-w-0 rounded-xl border border-slate-200 bg-white shadow-[0_20px_60px_-40px_rgba(15,23,42,.55)]"><div className="border-b border-slate-200 bg-[linear-gradient(120deg,#0f172a_0%,#172554_100%)] px-6 py-6 text-white sm:px-8"><p className="font-mono text-xs uppercase tracking-[.18em] text-blue-300">{current.label} · {examMode ? 'Standard difficulty' : drill === 'typing' ? '60 seconds' : drill === 'entry' ? 'Full record' : difficultySettings[difficulty].label}</p><h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">{examMode ? 'One uninterrupted timed practice exam.' : 'Train one ability at a time.'}</h1><p className="mt-2 text-sm leading-relaxed text-slate-300">{examMode ? 'Complete four mixed cycles in 20 minutes. Your result is a practice metric only, never an official score.' : 'Repeat the round until precision feels automatic, then layer in the interruption.'}</p><p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-300">{examMode ? <>Build a baseline first with the <Link href="/criticall-test" className="font-semibold text-blue-200 underline-offset-4 hover:underline">12-item CritiCall practice diagnostic</Link>, then return for this continuous timed session.</> : <>Unsure which skill to choose? Take the <Link href="/criticall-test" className="font-semibold text-blue-200 underline-offset-4 hover:underline">free CritiCall practice test</Link> for a four-category score and a recommended drill.</>}</p>{examMode && <Link href="/train" className="mt-4 inline-flex text-sm font-semibold text-blue-200 underline-offset-4 hover:underline">Return to Training Mode</Link>}</div><div className="p-6 sm:p-8">{!mounted ? <div className="min-h-80 animate-pulse rounded-lg bg-slate-100" /> : <>{drill === 'entry' && <EntryRound key={round} onNext={nextRound} />}{drill === 'typing' && <TypingRound key={round} onNext={nextRound} />}{drill === 'memory' && <MemoryRound key={round} difficulty={difficulty} onNext={nextRound} />}{drill === 'audio' && <AudioRound key={round} difficulty={difficulty} onNext={nextRound} />}{drill === 'summary' && <SummaryRound key={round} difficulty={difficulty} onNext={nextRound} />}{drill === 'pressure' && <PressureRound key={round} difficulty={difficulty} onNext={nextRound} />}{drill === 'simulation' && <TimedSimulationRound key={round} difficulty="normal" examMode={examMode} onNext={nextRound} />}</>}</div></section></div></main>
}

export default function TrainPage() { return <TrainingExperience /> }

function DataFields({ value, onChange, disabled = false }: { value: Fields; onChange: (next: Fields) => void; disabled?: boolean }) {
  return <div className="grid gap-4 sm:grid-cols-2">{([['name', 'Caller name'], ['address', 'Address'], ['phone', 'Phone'], ['plate', 'Plate']] as Array<[keyof Fields, string]>).map(([key, label]) => <label key={key}><span className="mb-1.5 block font-mono text-[.65rem] font-medium uppercase tracking-[.15em] text-slate-500">{label}</span><input disabled={disabled} value={value[key]} onChange={(event) => onChange({ ...value, [key]: event.target.value })} className="h-11 w-full rounded-md border border-slate-300 px-3 font-mono text-sm outline-none transition focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10 disabled:bg-slate-100" /></label>)}</div>
}

function RecordCard({ record }: { record: Fields }) { return <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-sm leading-7 text-slate-800">CALLER: {record.name}<br />LOCATION: {record.address}<br />CALLBACK: {record.phone}<br />VEHICLE PLATE: {record.plate}</div> }

function AudioPlayer({ script, rate = difficultySettings.normal.audioRate, allowReplay = true }: { script: string; rate?: number; allowReplay?: boolean }) {
  const [unavailable, setUnavailable] = useState(false); const [played, setPlayed] = useState(false)
  const [playing, setPlaying] = useState(false)
  function play() { if (!allowReplay && played) return; const started = speakEnglish(script, rate, { onStart: () => { setPlayed(true); setPlaying(true); setUnavailable(false) }, onEnd: () => setPlaying(false), onError: () => { setPlaying(false); setUnavailable(true) } }); if (!started) setUnavailable(true) }
  return <><button type="button" disabled={!allowReplay && played} onClick={play} className="flex w-full items-center gap-4 rounded-lg bg-slate-950 p-5 text-left text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-500"><span className="grid size-11 place-items-center rounded bg-blue-600">{playing ? <Volume2 className="size-5" /> : <Play className="size-5" />}</span><span><span className="block font-semibold">{playing ? 'Playing caller audio…' : !allowReplay && played ? 'Audio already played' : 'Play caller audio'}</span><span className="mt-1 block font-mono text-xs uppercase tracking-wider text-slate-400">{allowReplay ? 'Replay available · normal pace' : 'One playback only · standard pace'}</span></span></button>{unavailable && <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">An English browser voice is required for this drill. Add an English voice in your device settings or try Chrome before treating this as an audio-practice score.</p>}</>
}

function Result({ value, onNext, label = 'Accuracy', detail }: { value: number; onNext: () => void; label?: string; detail?: string }) { return <div className="mt-7 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4"><div><p className="font-mono text-[.65rem] font-semibold uppercase tracking-[.15em] text-emerald-700">Round complete</p><p className="mt-1 text-lg font-semibold text-slate-950">{label}: {value}%</p>{detail ? <p className="mt-1 text-sm font-medium text-slate-600">{detail}</p> : null}</div><button type="button" onClick={onNext} className="inline-flex h-10 items-center gap-2 rounded-md bg-slate-950 px-4 text-sm font-semibold text-white transition hover:bg-slate-800">Next round <ArrowRight className="size-4" /></button></div> }
function RoundButton({ label, onClick, disabled = false }: { label: string; onClick: () => void; disabled?: boolean }) { return <div className="mt-8 flex justify-end"><button type="button" disabled={disabled} onClick={onClick} className="inline-flex h-11 items-center gap-2 rounded-md bg-blue-700 px-5 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-300">{label}<Check className="size-4" /></button></div> }

function FieldFeedback({ answer, response }: { answer: Fields; response: Fields }) { return <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-4"><p className="font-mono text-[.65rem] font-semibold uppercase tracking-[.15em] text-slate-500">Item feedback</p><div className="mt-3 grid gap-2 sm:grid-cols-2">{([['name', 'Caller name'], ['address', 'Address'], ['phone', 'Phone'], ['plate', 'Plate']] as Array<[keyof Fields, string]>).map(([key, label]) => { const correct = normalize(answer[key]) === normalize(response[key]); return <div key={key} className={`rounded-md border px-3 py-2 text-sm ${correct ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-950'}`}><span className="font-semibold">{label}: </span>{correct ? 'Correct' : `Expected ${answer[key]}`}</div> })}</div></div> }

function SummaryFeedback({ scenario, response }: { scenario: CallSummaryScenario; response: string }) { const normalizedResponse = normalize(response); return <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-4"><p className="font-mono text-[.65rem] font-semibold uppercase tracking-[.15em] text-slate-500">Item feedback</p><div className="mt-3 space-y-2">{scenario.facts.map((fact) => { const included = fact.keywords.every((keyword) => normalizedResponse.includes(normalize(keyword))); return <div key={fact.label} className={`rounded-md border px-3 py-2 text-sm ${included ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-950'}`}><span className="font-semibold">{fact.label}: </span>{included ? 'Covered' : `Missing (${fact.keywords.join(', ')})`}</div> })}</div></div> }

function emptyCopyEntry(): CopyEntryRecord {
  return { firstName: '', lastName: '', phone: '', address: '', city: '', zip: '', vin: '', plate: '', license: '' }
}

function EntryRound({ onNext }: { onNext: () => void }) {
  const [round] = useState(() => generateCopyEntryRound())
  const [value, setValue] = useState<CopyEntryRecord>(emptyCopyEntry)
  const [grade, setGrade] = useState<ReturnType<typeof scoreCopyEntry> | null>(null)
  const [seconds, setSeconds] = useState<number | null>(null)
  const startedAt = useRef(Date.now())
  const finished = grade !== null

  function updateField(key: CopyEntryField, next: string) {
    setValue((current) => ({ ...current, [key]: next.toUpperCase() }))
  }

  function complete() {
    const nextGrade = scoreCopyEntry(round, value)
    setGrade(nextGrade)
    setSeconds(Math.max(1, Math.round((Date.now() - startedAt.current) / 1000)))
    saveDrillResult('entry', nextGrade.score)
  }

  return (
    <>
      <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm leading-6 text-blue-950">
        <p className="font-semibold">{copyEntryInstruction(round.requested)}</p>
        <p className="mt-1">Letters and digits must match. Dashes in the phone number are optional. Leave every field that was not named empty. Pasting is turned off.</p>
      </div>
      <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-sm leading-7 text-slate-800">
        {copyEntryFields.map((key) => <div key={key}>{copyEntryLabels[key].toUpperCase()}: {round.record[key]}</div>)}
      </div>
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {copyEntryFields.map((key) => (
          <label key={key} className={key === 'address' || key === 'vin' ? 'sm:col-span-2' : undefined}>
            <span className="mb-1.5 block font-mono text-[.65rem] font-medium uppercase tracking-[.15em] text-slate-500">{copyEntryLabels[key]}</span>
            <input
              disabled={finished}
              value={value[key]}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              onPaste={(event) => event.preventDefault()}
              onDrop={(event) => event.preventDefault()}
              onChange={(event) => updateField(key, event.target.value)}
              className="h-11 w-full rounded-md border border-slate-300 px-3 font-mono text-sm uppercase outline-none transition focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10 disabled:bg-slate-100"
            />
          </label>
        ))}
      </div>
      {grade === null || seconds === null ? <RoundButton label="Score this round" onClick={complete} /> : <><CopyEntryFeedback grade={grade} /><Result value={grade.score} detail={`${seconds} seconds`} onNext={onNext} /></>}
    </>
  )
}

function CopyEntryFeedback({ grade }: { grade: ReturnType<typeof scoreCopyEntry> }) {
  return (
    <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-4">
      <p className="font-mono text-[.65rem] font-semibold uppercase tracking-[.15em] text-slate-500">Item feedback</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {grade.fields.map((field) => {
          const tone = field.status === 'correct' || field.status === 'blank' ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-950'
          const detail = field.status === 'correct' ? 'Correct' : field.status === 'blank' ? 'Left blank, as required' : field.status === 'extra' ? 'Not requested. Leave this blank.' : `Expected ${field.expected}`
          return <div key={field.key} className={`rounded-md border px-3 py-2 text-sm ${tone}`}><span className="font-semibold">{copyEntryLabels[field.key]}: </span>{detail}</div>
        })}
      </div>
    </div>
  )
}

type TypingMetrics = { wpm: number; accuracy: number; correctCharacters: number; typedCharacters: number }
function calculateTypingMetrics(passage: string, response: string, elapsedSeconds: number): TypingMetrics { const correctCharacters = Array.from(response).reduce((total, character, index) => total + Number(character === passage[index]), 0); const typedCharacters = response.length; const accuracy = typedCharacters ? Math.round((correctCharacters / typedCharacters) * 100) : 0; const wpm = Math.round(((typedCharacters / 5) / Math.max(elapsedSeconds, 1)) * 60 * (accuracy / 100)); return { wpm, accuracy, correctCharacters, typedCharacters } }

function TypingRound({ onNext }: { onNext: () => void }) { const [passage] = useState(() => generateTypingPassage()); const [response, setResponse] = useState(''); const [remaining, setRemaining] = useState(60); const [started, setStarted] = useState(false); const [result, setResult] = useState<TypingMetrics | null>(null); const saveResult = (elapsedSeconds: number) => { if (result) return; const metrics = calculateTypingMetrics(passage, response, elapsedSeconds); setResult(metrics); saveDrillResult('typing', metrics.accuracy, undefined, { wpm: metrics.wpm, accuracy: metrics.accuracy }) }; const finishOnTimeout = useEffectEvent(() => saveResult(60)); useEffect(() => { if (!started || result || remaining === 0) return; const timer = window.setTimeout(() => { if (remaining === 1) { setRemaining(0); finishOnTimeout() } else setRemaining((value) => value - 1) }, 1000); return () => window.clearTimeout(timer) }, [remaining, result, started]); return <><p className="text-sm leading-relaxed text-slate-600">Type the caller record for 60 seconds. Each run is a new record, written in a different order. Net WPM reflects both speed and character-level accuracy.</p>{!started ? <div className="mt-7 rounded-lg border border-blue-200 bg-blue-50 p-5"><p className="font-semibold text-blue-950">The timer begins when you start.</p><p className="mt-1 text-sm text-blue-900">Do not paste text; this is a personal practice metric, saved only in this browser.</p><RoundButton label="Start 60-second test" onClick={() => setStarted(true)} /></div> : <><div className="mt-6 flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 p-4"><span className="font-mono text-xs font-semibold uppercase tracking-[.15em] text-slate-500">Time remaining</span><strong className={`font-mono text-3xl ${remaining <= 10 ? 'text-rose-600' : 'text-slate-950'}`}>0:{String(remaining).padStart(2, '0')}</strong></div><div className="mt-5 select-none rounded-lg border border-slate-200 bg-slate-50 p-5 text-base leading-8 text-slate-800">{passage}</div><textarea autoFocus value={response} disabled={result !== null} onChange={(event) => setResponse(event.target.value)} rows={6} spellCheck={false} placeholder="Start typing here…" className="mt-5 w-full rounded-md border border-slate-300 p-4 text-base leading-7 outline-none transition focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10 disabled:bg-slate-100" />{result === null ? <RoundButton label="Finish early" onClick={() => saveResult(60 - remaining)} /> : <><div className="mt-6 grid gap-3 sm:grid-cols-3"><div className="rounded-lg bg-slate-950 p-4 text-white"><p className="font-mono text-[.65rem] uppercase tracking-[.15em] text-slate-400">Net WPM</p><p className="mt-1 font-mono text-3xl font-bold">{result.wpm}</p></div><div className="rounded-lg border border-slate-200 bg-slate-50 p-4"><p className="font-mono text-[.65rem] uppercase tracking-[.15em] text-slate-500">Accuracy</p><p className="mt-1 font-mono text-3xl font-bold">{result.accuracy}%</p></div><div className="rounded-lg border border-slate-200 bg-slate-50 p-4"><p className="font-mono text-[.65rem] uppercase tracking-[.15em] text-slate-500">Exact characters</p><p className="mt-1 font-mono text-3xl font-bold">{result.correctCharacters}/{result.typedCharacters}</p></div></div><Result value={result.accuracy} label="Typing accuracy" onNext={onNext} /></>}</>}</> }

function MemoryRound({ onNext, difficulty }: { onNext: () => void; difficulty: TrainingDifficulty }) { const [code] = useState(() => generateMemoryCode(difficulty)); const [visible, setVisible] = useState(true); const [answer, setAnswer] = useState(''); const [result, setResult] = useState<number | null>(null); useEffect(() => { const timer = window.setTimeout(() => setVisible(false), difficultySettings[difficulty].memoryDuration); return () => window.clearTimeout(timer) }, [difficulty]); function complete() { const next = normalize(answer) === normalize(code) ? 100 : 0; setResult(next); saveDrillResult('memory', next, difficulty) }; return <><p className="text-sm leading-relaxed text-slate-600">Memorize the code before it clears. No notes—just recall.</p><div className="mt-8 grid min-h-32 place-items-center rounded-lg border border-slate-200 bg-slate-50 px-5 text-center font-mono text-3xl font-bold tracking-[.24em] text-slate-950 sm:text-4xl">{visible ? code : '••••••'}</div>{!visible && <><input autoFocus value={answer} onChange={(event) => setAnswer(event.target.value.toUpperCase())} disabled={result !== null} maxLength={difficultySettings[difficulty].memoryLength} placeholder="ENTER CODE" className="mt-7 h-14 w-full rounded-md border border-slate-300 px-4 text-center font-mono text-xl font-semibold tracking-[.2em] outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10" />{result === null ? <RoundButton label="Score recall" onClick={complete} /> : <><div className={`mt-6 rounded-lg border p-4 text-sm ${result === 100 ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-950'}`}>{result === 100 ? 'Exact recall.' : <>Correct code: <strong className="font-mono tracking-[.14em]">{code}</strong></>}</div><Result value={result} onNext={onNext} /></>}</>}</> }

function AudioRound({ onNext, difficulty }: { onNext: () => void; difficulty: TrainingDifficulty }) { const [record] = useState(() => generateDataEntryScenario(difficulty)); const [value, setValue] = useState(emptyFields); const [result, setResult] = useState<number | null>(null); function complete() { const next = fieldScore(record, value); setResult(next); saveDrillResult('audio', next, difficulty) }; return <><p className="text-sm leading-relaxed text-slate-600">Play the caller, then enter the name, address, phone, and plate. Easy calls stay in a plain order. Normal and hard calls may correct one number, and hard calls add a sentence that is not a field. Enter the corrected detail. Replay is allowed while you are learning.</p><div className="mt-6"><AudioPlayer script={recordToAudioScript(record, difficulty)} rate={difficultySettings[difficulty].audioRate} /></div><div className="mt-6"><DataFields value={value} onChange={setValue} disabled={result !== null} /></div>{result === null ? <RoundButton label="Score audio entry" onClick={complete} /> : <><FieldFeedback answer={record} response={value} /><Result value={result} onNext={onNext} /></>}</> }

function SummaryRound({ onNext, difficulty }: { onNext: () => void; difficulty: TrainingDifficulty }) { const [scenario] = useState(() => generateCallSummaryScenario(difficulty)); const [summary, setSummary] = useState(''); const [result, setResult] = useState<number | null>(null); function complete() { const next = summaryScore(scenario, summary); setResult(next); saveDrillResult('summary', next, difficulty) }; return <><p className="text-sm leading-relaxed text-slate-600">Write a concise call note with the incident, location, callback number, and vehicle plate.</p><div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm leading-7 text-slate-800">{scenario.statement}</div><label className="mt-6 block"><span className="font-mono text-[.65rem] font-medium uppercase tracking-[.15em] text-slate-500">Your call note</span><textarea value={summary} disabled={result !== null} onChange={(event) => setSummary(event.target.value)} rows={6} placeholder="Write the essential facts in your own words…" className="mt-2 w-full rounded-md border border-slate-300 p-3 text-sm outline-none transition focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10 disabled:bg-slate-100" /></label>{result === null ? <RoundButton label="Score call note" onClick={complete} /> : <><SummaryFeedback scenario={scenario} response={summary} /><Result value={result} onNext={onNext} label="Fact coverage" /></>}</> }

function DecisionCard({ scenario, onChoose }: { scenario: { prompt: string }; onChoose: (service: DispatchService) => void }) { return <div className="mt-6 rounded-lg border-2 border-rose-400 bg-rose-50 p-5"><div className="flex gap-3"><BellRing className="mt-0.5 size-5 shrink-0 text-rose-600" /><div><p className="font-mono text-[.65rem] font-semibold uppercase tracking-[.15em] text-rose-700">Incoming incident</p><p className="mt-2 font-semibold text-slate-950">{scenario.prompt}</p><div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">{services.map((option) => <button type="button" key={option} onClick={() => onChoose(option)} className="h-10 rounded-md border border-rose-200 bg-white text-sm font-semibold transition hover:border-rose-500 hover:bg-rose-100">{option}</button>)}</div></div></div></div> }

function PressureRound({ onNext, difficulty }: { onNext: () => void; difficulty: TrainingDifficulty }) { const [scenario] = useState(() => generatePressureScenario(difficulty)); const [value, setValue] = useState(emptyFields); const [interrupted, setInterrupted] = useState(false); const [decision, setDecision] = useState<DispatchService | null>(null); const [result, setResult] = useState<number | null>(null); useEffect(() => { const timer = window.setTimeout(() => setInterrupted(true), difficultySettings[difficulty].interruptionDelay); return () => window.clearTimeout(timer) }, [difficulty]); const total = Math.round(fieldScore(scenario.record, value) * 0.75 + (decision === scenario.interruption.answer ? 25 : 0)); function complete() { setResult(total); saveDrillResult('pressure', total, difficulty) }; return <><p className="text-sm leading-relaxed text-slate-600">Enter the details. Stay with the task if a priority incident appears.</p><div className="mt-6"><RecordCard record={scenario.record} /></div><div className="mt-6"><DataFields value={value} onChange={setValue} disabled={(interrupted && !decision) || result !== null} /></div>{interrupted && !decision && <DecisionCard scenario={scenario.interruption} onChoose={setDecision} />}{decision && <p className="mt-5 flex items-center gap-2 text-sm font-medium text-emerald-700"><Check className="size-4" /> Routed. Finish the original record.</p>}{result === null ? <RoundButton label={decision ? 'Score pressure round' : interrupted ? 'Route the incident first' : 'Waiting for interruption…'} disabled={!decision} onClick={complete} /> : <><FieldFeedback answer={scenario.record} response={value} /><div className={`mt-4 rounded-lg border p-4 text-sm ${decision === scenario.interruption.answer ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-950'}`}>Routing: {decision === scenario.interruption.answer ? 'Correct' : `Expected ${scenario.interruption.answer}`}</div><Result value={result} onNext={onNext} /></>}</> }

function SimulationRound({ onNext }: { onNext: () => void }) {
  const [session] = useState(() => ({ entry: generateDataEntryScenario(), memory: generateMemoryCode(), audio: generateDataEntryScenario(), summary: generateCallSummaryScenario(), pressure: generatePressureScenario() }))
  const [stage, setStage] = useState<SimulationStage>('intro')
  const [entry, setEntry] = useState(emptyFields); const [audio, setAudio] = useState(emptyFields); const [pressure, setPressure] = useState(emptyFields); const [memory, setMemory] = useState(''); const [summary, setSummary] = useState(''); const [decision, setDecision] = useState<DispatchService | null>(null)
  useEffect(() => { if (stage !== 'memory-show') return; const timer = window.setTimeout(() => setStage('memory-answer'), 3500); return () => window.clearTimeout(timer) }, [stage])
  const scores = useMemo(() => ({ entry: fieldScore(session.entry, entry), memory: normalize(memory) === normalize(session.memory) ? 100 : 0, audio: fieldScore(session.audio, audio), summary: summaryScore(session.summary, summary), pressure: Math.round(fieldScore(session.pressure.record, pressure) * 0.75 + (decision === session.pressure.interruption.answer ? 25 : 0)) }), [audio, decision, entry, memory, pressure, session, summary])
  const total = Math.round(Object.values(scores).reduce((sum, score) => sum + score, 0) / 5)
  function finish() { saveDrillResult('simulation', total); setStage('result') }
  if (stage === 'intro') return <><p className="text-sm leading-relaxed text-slate-600">This five-part simulation blends the core skills into one short session. It is a practice simulation, not an official exam.</p><RoundButton label="Start simulation" onClick={() => setStage('entry')} /></>
  if (stage === 'result') return <><div className="grid gap-3 sm:grid-cols-2">{Object.entries(scores).map(([label, score]) => <div key={label} className="rounded-lg border border-slate-200 bg-slate-50 p-4"><p className="font-mono text-xs uppercase tracking-wider text-slate-500">{label}</p><p className="mt-1 font-mono text-2xl font-bold">{score}%</p></div>)}</div><Result value={total} label="Simulation score" onNext={onNext} /></>
  return <><div className="mb-6 flex items-center justify-between text-xs font-mono uppercase tracking-[.14em] text-slate-500"><span>Simulation preview</span><span>{['entry', 'memory-show', 'memory-answer', 'audio', 'summary', 'pressure'].indexOf(stage) + 1} / 5</span></div>{stage === 'entry' && <><p className="text-sm text-slate-600">1. Enter this record accurately.</p><div className="mt-5"><RecordCard record={session.entry} /></div><div className="mt-5"><DataFields value={entry} onChange={setEntry} /></div><RoundButton label="Continue to memory" onClick={() => setStage('memory-show')} /></>}{stage === 'memory-show' && <><p className="text-sm text-slate-600">2. Memorize this code. It will disappear shortly.</p><div className="mt-8 grid min-h-32 place-items-center rounded-lg border border-blue-200 bg-blue-50 font-mono text-3xl font-bold tracking-[.24em] text-blue-950">{session.memory}</div></>}{stage === 'memory-answer' && <><p className="text-sm text-slate-600">2. Enter the code you just saw.</p><input autoFocus value={memory} onChange={(event) => setMemory(event.target.value.toUpperCase())} maxLength={6} className="mt-6 h-14 w-full rounded-md border border-slate-300 px-4 text-center font-mono text-xl font-bold tracking-[.2em] outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10" /><RoundButton label="Continue to audio" onClick={() => setStage('audio')} /></>}{stage === 'audio' && <><p className="text-sm text-slate-600">3. Listen to the caller, then enter the details. If the caller corrects a number, enter the corrected one.</p><div className="mt-5"><AudioPlayer script={recordToAudioScript(session.audio)} /></div><div className="mt-5"><DataFields value={audio} onChange={setAudio} /></div><RoundButton label="Continue to summary" onClick={() => setStage('summary')} /></>}{stage === 'summary' && <><p className="text-sm text-slate-600">4. Summarize the essentials in a concise call note.</p><div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm leading-7 text-slate-800">{session.summary.statement}</div><textarea value={summary} onChange={(event) => setSummary(event.target.value)} rows={5} placeholder="Incident, location, callback, vehicle…" className="mt-5 w-full rounded-md border border-slate-300 p-3 text-sm outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10" /><RoundButton label="Continue to pressure task" onClick={() => setStage('pressure')} /></>}{stage === 'pressure' && <><p className="text-sm text-slate-600">5. Route the incident, then finish the original record.</p><div className="mt-5"><RecordCard record={session.pressure.record} /></div><div className="mt-5"><DataFields value={pressure} onChange={setPressure} disabled={!decision} /></div>{!decision ? <DecisionCard scenario={session.pressure.interruption} onChoose={setDecision} /> : <RoundButton label="Finish simulation" onClick={finish} />}</>}</>
}

const SIMULATION_SECONDS = 20 * 60
const SIMULATION_CYCLES = 4

function createSimulationSession(difficulty: TrainingDifficulty) {
  return { entry: generateDataEntryScenario(difficulty), memory: generateMemoryCode(difficulty), audio: generateDataEntryScenario(difficulty), summary: generateCallSummaryScenario(difficulty), pressure: generatePressureScenario(difficulty) }
}

function formatRemaining(seconds: number) {
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

function TimedSimulationRound({ onNext, difficulty, examMode = false }: { onNext: () => void; difficulty: TrainingDifficulty; examMode?: boolean }) {
  const [session, setSession] = useState(() => createSimulationSession(difficulty))
  const [stage, setStage] = useState<SimulationStage>('intro')
  const [cycle, setCycle] = useState(0)
  const [remaining, setRemaining] = useState(SIMULATION_SECONDS)
  const [cycleScores, setCycleScores] = useState<Array<Record<string, number>>>([])
  const [finalScore, setFinalScore] = useState<number | null>(null)
  const [entry, setEntry] = useState(emptyFields)
  const [audio, setAudio] = useState(emptyFields)
  const [pressure, setPressure] = useState(emptyFields)
  const [memory, setMemory] = useState('')
  const [summary, setSummary] = useState('')
  const [decision, setDecision] = useState<DispatchService | null>(null)

  useEffect(() => { if (stage !== 'memory-show') return; const timer = window.setTimeout(() => setStage('memory-answer'), difficultySettings[difficulty].memoryDuration); return () => window.clearTimeout(timer) }, [difficulty, stage])
  useEffect(() => { if (stage === 'intro' || stage === 'result') return; const timer = window.setInterval(() => setRemaining((value) => Math.max(0, value - 1)), 1000); return () => window.clearInterval(timer) }, [stage])
  useEffect(() => { if (remaining !== 0 || stage === 'intro' || stage === 'result') return; const timer = window.setTimeout(() => { const partial = cycleScores.length ? Math.round(cycleScores.reduce((sum, scores) => sum + averageSimulationScore(scores), 0) / cycleScores.length) : 0; setFinalScore(partial); saveDrillResult(examMode ? 'exam' : 'simulation', partial, difficulty, undefined, 'timeout'); setStage('result') }, 0); return () => window.clearTimeout(timer) }, [cycleScores, difficulty, examMode, remaining, stage])

  const scores = useMemo(() => ({ entry: fieldScore(session.entry, entry), memory: normalize(memory) === normalize(session.memory) ? 100 : 0, audio: fieldScore(session.audio, audio), summary: summaryScore(session.summary, summary), pressure: Math.round(fieldScore(session.pressure.record, pressure) * 0.75 + (decision === session.pressure.interruption.answer ? 25 : 0)) }), [audio, decision, entry, memory, pressure, session, summary])

  function resetCycle() {
    setSession(createSimulationSession(difficulty))
    setEntry(emptyFields()); setAudio(emptyFields()); setPressure(emptyFields()); setMemory(''); setSummary(''); setDecision(null)
    setStage('entry')
  }

  function completeCycle() {
    const nextScores = [...cycleScores, scores]
    if (cycle + 1 === SIMULATION_CYCLES) {
      const total = Math.round(nextScores.reduce((sum, item) => sum + averageSimulationScore(item), 0) / nextScores.length)
      setCycleScores(nextScores); setFinalScore(total); saveDrillResult(examMode ? 'exam' : 'simulation', total, difficulty); setStage('result')
      return
    }
    setCycleScores(nextScores); setCycle((value) => value + 1); resetCycle()
  }

  if (stage === 'intro') return <><div className="rounded-lg border border-blue-200 bg-blue-50 p-5"><p className="font-mono text-xs font-semibold uppercase tracking-[.16em] text-blue-700">{examMode ? '20-minute timed practice exam' : '20-minute full simulation'}</p><p className="mt-2 text-sm leading-relaxed text-slate-700">Complete four mixed cycles. Each cycle includes data entry, memory, audio detail entry, call summarization, and an interruption decision. The session timer runs continuously once you start.</p></div><RoundButton label={examMode ? 'Start timed practice exam' : 'Start 20-minute simulation'} onClick={() => { if (examMode) trackFunnelEvent('exam_start', { drill: 'exam', difficulty }); setStage('entry') }} /></>
  if (stage === 'result') { const allScores = [...cycleScores]; const focus = lowestSimulationSkill(allScores); return <><div className="rounded-lg border border-slate-200 bg-slate-50 p-5"><p className="font-mono text-xs uppercase tracking-[.16em] text-slate-500">Session complete</p><div className="mt-2 flex items-end gap-3"><strong className="font-mono text-5xl tracking-tight">{finalScore ?? 0}</strong><span className="mb-1 text-slate-500">/ 100</span></div><p className="mt-3 text-sm text-slate-600">{remaining === 0 ? 'Time expired before the session was complete.' : `Completed ${cycleScores.length} of ${SIMULATION_CYCLES} mixed cycles.`}</p><div className="mt-5 grid gap-3 sm:grid-cols-2">{simulationAverages(allScores).map(([label, value]) => <div key={label} className="rounded-md border border-slate-200 bg-white p-3"><p className="font-mono text-xs uppercase tracking-wider text-slate-500">{label}</p><p className="mt-1 font-mono text-xl font-bold">{value}%</p></div>)}</div><p className="mt-5 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">Recommended focus: <strong>{focus}</strong>. Return to that individual drill before your next mixed session.</p></div><Result value={finalScore ?? 0} label="Simulation score" onNext={onNext} /></> }

  const taskNumber = stage === 'entry' ? 1 : stage.startsWith('memory') ? 2 : stage === 'audio' ? 3 : stage === 'summary' ? 4 : 5
  return <><div className="mb-6 flex flex-wrap items-center justify-between gap-3"><div><p className="font-mono text-xs uppercase tracking-[.14em] text-slate-500">Cycle {cycle + 1} of {SIMULATION_CYCLES} · task {taskNumber} of 5</p><div className="mt-2 h-1.5 w-48 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-blue-700 transition-all" style={{ width: `${((cycle * 5 + taskNumber) / (SIMULATION_CYCLES * 5)) * 100}%` }} /></div></div><span className={`rounded-md px-3 py-2 font-mono text-lg font-bold ${remaining < 120 ? 'bg-rose-50 text-rose-700' : 'bg-slate-950 text-white'}`}>{formatRemaining(remaining)}</span></div>{stage === 'entry' && <><p className="text-sm text-slate-600">Enter this record accurately.</p><div className="mt-5"><RecordCard record={session.entry} /></div><div className="mt-5"><DataFields value={entry} onChange={setEntry} /></div><RoundButton label="Continue to memory" onClick={() => setStage('memory-show')} /></>}{stage === 'memory-show' && <><p className="text-sm text-slate-600">Memorize this code. It will disappear after a few seconds.</p><div className="mt-8 grid min-h-32 place-items-center rounded-lg border border-blue-200 bg-blue-50 font-mono text-3xl font-bold tracking-[.24em] text-blue-950">{session.memory}</div></>}{stage === 'memory-answer' && <><p className="text-sm text-slate-600">Enter the code you just saw.</p><input autoFocus value={memory} onChange={(event) => setMemory(event.target.value.toUpperCase())} maxLength={difficultySettings[difficulty].memoryLength} className="mt-6 h-14 w-full rounded-md border border-slate-300 px-4 text-center font-mono text-xl font-bold tracking-[.2em] outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10" /><RoundButton label="Continue to audio" onClick={() => setStage('audio')} /></>}{stage === 'audio' && <><p className="text-sm text-slate-600">Listen to the caller, then enter the details. If the caller corrects a number, enter the corrected one.</p><div className="mt-5"><AudioPlayer script={recordToAudioScript(session.audio, difficulty)} rate={difficultySettings[difficulty].audioRate} allowReplay={!examMode} /></div><div className="mt-5"><DataFields value={audio} onChange={setAudio} /></div><RoundButton label="Continue to summary" onClick={() => setStage('summary')} /></>}{stage === 'summary' && <><p className="text-sm text-slate-600">Write a concise call note with the essential facts.</p><div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm leading-7 text-slate-800">{session.summary.statement}</div><textarea value={summary} onChange={(event) => setSummary(event.target.value)} rows={5} placeholder="Incident, location, callback, vehicle…" className="mt-5 w-full rounded-md border border-slate-300 p-3 text-sm outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10" /><RoundButton label="Continue to interruption" onClick={() => setStage('pressure')} /></>}{stage === 'pressure' && <><p className="text-sm text-slate-600">Route the incoming incident, then finish the original record.</p><div className="mt-5"><RecordCard record={session.pressure.record} /></div><div className="mt-5"><DataFields value={pressure} onChange={setPressure} disabled={!decision} /></div>{!decision ? <DecisionCard scenario={session.pressure.interruption} onChoose={setDecision} /> : <RoundButton label={cycle + 1 === SIMULATION_CYCLES ? (examMode ? 'Finish practice exam' : 'Finish simulation') : 'Start next cycle'} onClick={completeCycle} />}</>}</>
}

function averageSimulationScore(scores: Record<string, number>) {
  const values = Object.values(scores)
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length)
}

function simulationAverages(cycles: Array<Record<string, number>>) {
  const labels = ['entry', 'memory', 'audio', 'summary', 'pressure']
  return labels.map((label) => [label, cycles.length ? Math.round(cycles.reduce((sum, cycle) => sum + (cycle[label] ?? 0), 0) / cycles.length) : 0] as const)
}

function lowestSimulationSkill(cycles: Array<Record<string, number>>) {
  return simulationAverages(cycles).sort(([, left], [, right]) => left - right)[0]?.[0] ?? 'Data Entry'
}
