'use client'

/**
 * A "camera-off" style participant tile for the video-call view.
 *
 * The 3D office renders avatars with three.js, which is useless in a flat call
 * grid. Here every agent gets a deterministic gradient + initials so the same
 * person always looks the same, without shipping avatar images or hitting the
 * network (the repo's air-gap check forbids outside requests).
 */

const PALETTES: Array<[string, string]> = [
  ['#7be3b0', '#1f6f52'],
  ['#7db8ff', '#1d4f86'],
  ['#ffb86b', '#8a4b16'],
  ['#e58cff', '#5c2a86'],
  ['#ff8f8f', '#7a2f34'],
  ['#8fe3ff', '#1e5f75'],
  ['#c9e86b', '#4f6a12'],
  ['#ffd166', '#7a5710'],
]

function hashName(name: string): number {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0
  return h
}

export function initialsOf(name: string): string {
  const words = name
    .replace(/[_-]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
  if (!words.length) return '?'
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return (words[0][0] + words[words.length - 1][0]).toUpperCase()
}

export default function AgentAvatar({
  name,
  displayName,
  subtitle,
  speaking = false,
  muted = false,
}: {
  name: string
  displayName?: string
  /** Role shown under the name; hidden when it would repeat the name. */
  subtitle?: string
  speaking?: boolean
  muted?: boolean
}) {
  const label = displayName || name
  const sub = subtitle && subtitle !== label ? subtitle : name !== label ? name : ''
  const [c1, c2] = PALETTES[hashName(name) % PALETTES.length]

  return (
    <div className={`vc-tile ${speaking ? 'speaking' : ''}`}>
      <div
        className="absolute inset-0"
        style={{
          background: `radial-gradient(120% 120% at 28% 18%, ${c1}33, transparent 58%), linear-gradient(135deg, ${c2} 0%, #0b1116 100%)`,
        }}
      />
      {/* soft vignette so the initials always have contrast */}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_42%,transparent_0%,rgba(4,8,11,.55)_100%)]" />

      <div className="absolute inset-0 grid place-items-center">
        <span className="vc-initials">{initialsOf(label)}</span>
      </div>

      {speaking && (
        <div className="absolute bottom-14 left-1/2 flex h-7 -translate-x-1/2 items-end gap-1">
          {[0, 1, 2, 3, 4].map((i) => (
            <span key={i} className="vc-bar" style={{ animationDelay: `${i * 0.11}s` }} />
          ))}
        </div>
      )}

      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/80 to-transparent px-3 pb-2 pt-8">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-white">{label}</div>
          {sub && <div className="truncate text-[11px] text-white/55">{sub}</div>}
        </div>
        <span className={`vc-mic ${muted ? 'off' : 'on'}`} title={muted ? 'muted' : 'live'}>
          {muted ? '🔇' : '🎙'}
        </span>
      </div>
    </div>
  )
}
