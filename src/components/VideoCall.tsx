'use client'

/**
 * Video-call view for a live Hermes meeting.
 *
 * The 3D office answers "where is everyone?"; this page answers "what does the
 * meeting look like if I joined it as a call?". It reads the same store the
 * office uses (`/api/hermes/meeting` polling), so starting a meeting in the
 * office and opening /call shows the same participants and turns live.
 *
 * No external assets: avatars are deterministic gradients, and speech uses the
 * browser's own SpeechSynthesis. Nothing leaves the machine except the LLM calls
 * Hermes already makes.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { startPolling, useOffice } from '@/lib/store'
import type { Meeting, MeetingMode } from '@/types/hermes'
import AgentAvatar, { initialsOf } from './AgentAvatar'

function hashName(name: string): number {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0
  return h
}

function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function stateLabel(state: Meeting['state']): string {
  switch (state) {
    case 'running':
      return 'LIVE'
    case 'queued':
      return 'STARTING'
    case 'done':
      return 'ENDED'
    case 'cancelled':
      return 'CANCELLED'
    case 'error':
      return 'ERROR'
    default:
      return 'IDLE'
  }
}

export default function VideoCall() {
  const meeting = useOffice((s) => s.meeting)
  const agents = useOffice((s) => s.agents)
  const configured = useOffice((s) => s.meetingConfigured)
  const refresh = useOffice((s) => s.refreshMeeting)

  const [joined, setJoined] = useState(false)
  const [ttsOn, setTtsOn] = useState(true)
  const [showTranscript, setShowTranscript] = useState(true)
  const [now, setNow] = useState(Date.now())
  const [startedAt, setStartedAt] = useState<number>(Date.now())
  const [err, setErr] = useState<string | null>(null)

  // Quick-start form (only shown when nothing is running).
  const [topic, setTopic] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [mode, setMode] = useState<MeetingMode>('simulasi')
  const [busy, setBusy] = useState(false)

  const spokenRef = useRef(0)
  const meetingIdRef = useRef<string | null>(null)
  const transcriptRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => startPolling(), [])

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

  // Preselect a sensible roster for the quick-start form.
  useEffect(() => {
    if (picked.length || agents.length < 2) return
    setPicked(agents.slice(0, Math.min(3, agents.length)).map((a) => a.name))
  }, [agents, picked.length])

  // New meeting id => reset the clock and never read old turns aloud.
  useEffect(() => {
    if (!meeting) return
    if (meetingIdRef.current !== meeting.id) {
      meetingIdRef.current = meeting.id
      spokenRef.current = meeting.turns.length
      setStartedAt(meeting.turns[0]?.ts || Date.now())
    }
  }, [meeting])

  // Speak only turns that arrived after joining.
  useEffect(() => {
    if (!joined || !ttsOn || !meeting) return
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
    const turns = meeting.turns
    if (turns.length <= spokenRef.current) return
    const fresh = turns.slice(spokenRef.current)
    spokenRef.current = turns.length
    const voices = window.speechSynthesis.getVoices().filter((v) => /^en[-_]/i.test(v.lang))
    for (const t of fresh) {
      if (!t.text?.trim()) continue
      const u = new SpeechSynthesisUtterance(t.text.slice(0, 700))
      if (voices.length) u.voice = voices[hashName(t.speaker) % voices.length]
      u.pitch = 0.82 + (hashName(t.speaker) % 45) / 100
      u.rate = 1.02
      window.speechSynthesis.speak(u)
    }
  }, [meeting?.turns.length, joined, ttsOn, meeting])

  useEffect(() => {
    if (!ttsOn && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel()
    }
  }, [ttsOn])

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel()
      }
    }
  }, [])

  const agentMap = useMemo(() => {
    const m = new Map<string, (typeof agents)[number]>()
    for (const a of agents) m.set(a.name.toLowerCase(), a)
    return m
  }, [agents])

  const displayOf = (name: string) => agentMap.get(name.toLowerCase())?.displayName || name
  const roleOf = (name: string) => agentMap.get(name.toLowerCase())?.role || 'agent'

  const participants = meeting?.participants?.length
    ? meeting.participants
    : agents.slice(0, 4).map((a) => a.name)

  const latest = meeting?.turns?.[meeting.turns.length - 1]
  const speaker = meeting?.currentSpeaker || latest?.speaker || ''
  const isLive = meeting?.state === 'running' || meeting?.state === 'queued'

  useEffect(() => {
    transcriptRef.current?.scrollTo({ top: transcriptRef.current.scrollHeight, behavior: 'smooth' })
  }, [meeting?.turns.length])

  function join() {
    setJoined(true)
    spokenRef.current = meeting?.turns.length || 0
  }

  async function startMeeting() {
    setBusy(true)
    setErr(null)
    try {
      const res = await fetch('/api/hermes/meeting', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: topic.trim() || 'Team sync', participants: picked, mode }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error?.message || 'Meeting start nahi hui')
      await refresh()
      setJoined(true)
      spokenRef.current = 0
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function cancelMeeting() {
    if (!meeting) return
    try {
      await fetch('/api/hermes/meeting/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: meeting.id }),
      })
      await refresh()
    } catch {
      /* the next poll will show the real state */
    }
  }

  function downloadMinutes() {
    if (!meeting?.minutes) return
    const blob = new Blob([meeting.minutes], { type: 'text/markdown' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `minutes-${meeting.id}.md`
    a.click()
    URL.revokeObjectURL(url)
  }

  const cols = participants.length <= 1 ? 1 : participants.length <= 4 ? 2 : 3

  /* ------------------------------------------------------------- lobby ---- */
  if (!joined) {
    return (
      <div className="vc-root vc-lobby">
        <div className="vc-lobby-card">
          <div className="flex items-center gap-3">
            <span className="vc-brand">Hermes Meet</span>
            <span className={`vc-badge ${isLive ? 'live' : ''}`}>{meeting ? stateLabel(meeting.state) : 'NO MEETING'}</span>
          </div>

          <h1 className="mt-5 text-2xl font-semibold text-white">
            {meeting?.topic || 'Start a meeting'}
          </h1>
          <p className="mt-1 text-sm text-white/55">
            {meeting
              ? `${participants.length} participants · mode ${meeting.mode === 'a2a' ? 'A2A (real agents)' : 'simulasi (LLM gateway)'}`
              : 'Koi live meeting nahi hai. Neeche se turant start kar sakte ho, ya office me "Ruang rapat" se start karo.'}
          </p>

          {meeting ? (
            <>
              <div className="mt-6 flex flex-wrap gap-3">
                {participants.map((p) => (
                  <div key={p} className="flex w-24 flex-col items-center gap-2">
                    <div className="h-24 w-24 overflow-hidden rounded-2xl">
                      <AgentAvatar name={p} displayName={displayOf(p)} />
                    </div>
                    <span className="w-full truncate text-center text-[11px] text-white/70">
                      {displayOf(p)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="mt-7 flex items-center gap-3">
                <button className="vc-join-btn" onClick={join}>
                  Join meeting
                </button>
                <Link href="/" className="vc-ghost-btn">
                  ← Back to office
                </Link>
              </div>
            </>
          ) : (
            <div className="mt-6 space-y-4">
              <input
                className="vc-input"
                placeholder="Meeting topic — e.g. Q1 launch review"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
              />

              <div>
                <div className="vc-label">Participants ({picked.length}/4)</div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {agents.map((a) => {
                    const on = picked.includes(a.name)
                    return (
                      <button
                        key={a.name}
                        className={`vc-chip ${on ? 'on' : ''}`}
                        onClick={() =>
                          setPicked((prev) =>
                            on ? prev.filter((x) => x !== a.name) : prev.length >= 4 ? prev : [...prev, a.name],
                          )
                        }
                      >
                        {a.displayName}
                      </button>
                    )
                  })}
                  {!agents.length && <span className="text-xs text-white/45">Koi agent profile nahi mili.</span>}
                </div>
              </div>

              <div>
                <div className="vc-label">Mode</div>
                <div className="mt-2 flex gap-2">
                  <button className={`vc-chip ${mode === 'simulasi' ? 'on' : ''}`} onClick={() => setMode('simulasi')}>
                    Simulasi
                  </button>
                  <button className={`vc-chip ${mode === 'a2a' ? 'on' : ''}`} onClick={() => setMode('a2a')}>
                    A2A (real agents)
                  </button>
                </div>
              </div>

              {err && <div className="vc-error">{err}</div>}
              {!configured && (
                <div className="vc-note">
                  LLM configured nahi hai — <code>AI_BASE_URL</code> aur <code>AI_API_KEY</code> set karo.
                </div>
              )}

              <div className="flex items-center gap-3">
                <button
                  className="vc-join-btn"
                  disabled={busy || picked.length < 2 || !configured}
                  onClick={startMeeting}
                >
                  {busy ? 'Starting…' : 'Start & join'}
                </button>
                <Link href="/" className="vc-ghost-btn">
                  ← Back to office
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    )
  }

  /* -------------------------------------------------------------- call ---- */
  return (
    <div className="vc-root">
      <header className="vc-header">
        <div className="flex min-w-0 items-center gap-3">
          <span className="vc-brand">Hermes Meet</span>
          <span className={`vc-badge ${isLive ? 'live' : ''}`}>{meeting ? stateLabel(meeting.state) : 'WAITING'}</span>
          <span className="truncate text-xs text-white/55">{meeting?.topic || 'No active meeting'}</span>
        </div>
        <div className="flex items-center gap-3 text-xs text-white/55">
          <span>{participants.length} participants</span>
          <span className="vc-clock">{formatClock(now - startedAt)}</span>
          <Link href="/" className="vc-ghost-btn">
            ← Office
          </Link>
        </div>
      </header>

      <main className={`vc-main ${showTranscript ? 'with-side' : ''}`}>
        <section className="vc-grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {participants.map((p) => (
            <AgentAvatar
              key={p}
              name={p}
              displayName={displayOf(p)}
              subtitle={roleOf(p)}
              speaking={isLive && speaker === p}
              muted={!(isLive && speaker === p)}
            />
          ))}
        </section>

        {showTranscript && (
          <aside className="vc-side">
            <div className="vc-side-head">
              <span>Transcript</span>
              <span className="text-white/40">{meeting?.turns.length || 0} turns</span>
            </div>
            <div ref={transcriptRef} className="vc-transcript">
              {meeting?.turns.map((t, i) => (
                <div key={i} className={`vc-turn ${speaker === t.speaker && isLive ? 'talk' : ''}`}>
                  <div className="vc-turn-who">
                    <span className="vc-turn-avatar">{initialsOf(displayOf(t.speaker))}</span>
                    <span className="truncate">{displayOf(t.speaker)}</span>
                    <i>{t.kind}{t.round ? ` · r${t.round}` : ''}</i>
                  </div>
                  <div className="vc-turn-text">{t.text}</div>
                </div>
              ))}
              {!meeting?.turns.length && <div className="vc-empty">Meeting shuru hone wali hai…</div>}
            </div>
          </aside>
        )}
      </main>

      <div className="vc-caption">
        <div className="vc-caption-who">
          {speaker ? displayOf(speaker) : 'Waiting'}
          {speaker && roleOf(speaker) !== displayOf(speaker) && <span>{roleOf(speaker)}</span>}
        </div>
        <div className="vc-caption-text">
          {latest?.text || (meeting ? 'Agli baat ka intezaar…' : 'Koi live meeting nahi mili.')}
        </div>
      </div>

      <footer className="vc-controls">
        <button className={`vc-ctrl ${ttsOn ? 'on' : ''}`} onClick={() => setTtsOn((v) => !v)}>
          {ttsOn ? '🔊 Voice on' : '🔇 Voice off'}
        </button>
        <button className={`vc-ctrl ${showTranscript ? 'on' : ''}`} onClick={() => setShowTranscript((v) => !v)}>
          💬 Transcript
        </button>
        {meeting?.minutes && (
          <button className="vc-ctrl" onClick={downloadMinutes}>
            📄 Minutes
          </button>
        )}
        {isLive && (
          <button className="vc-ctrl danger" onClick={cancelMeeting}>
            ⏹ End meeting
          </button>
        )}
        <Link href="/" className="vc-ctrl">
          🚪 Leave
        </Link>
      </footer>
    </div>
  )
}
