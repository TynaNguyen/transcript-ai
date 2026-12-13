import { useState } from 'react'
import { Pencil, Check } from 'lucide-react'

interface SpeakerRenameListProps {
  speakers: string[]
  speakerNames: Record<string, string>
  onRename: (label: string, name: string) => void
}

/** List of detected speakers; click the pencil to give one a real name */
export default function SpeakerRenameList({ speakers, speakerNames, onRename }: SpeakerRenameListProps) {
  const [editing, setEditing] = useState<string | null>(null)
  const [value, setValue] = useState('')

  function commit(label: string) {
    if (value.trim()) onRename(label, value.trim())
    setEditing(null)
    setValue('')
  }

  return (
    <div className="space-y-2">
      {speakers.map((speaker) => (
        <div key={speaker} className="flex items-center gap-2">
          <span className="text-tiny tag-default w-20 shrink-0 truncate">{speaker}</span>
          {editing === speaker ? (
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <input
                className="input py-1 text-small min-w-0"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commit(speaker)
                  if (e.key === 'Escape') setEditing(null)
                }}
                autoFocus
              />
              <button onClick={() => commit(speaker)} className="text-text-2 hover:text-text">
                <Check size={15} />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <span className="text-small truncate">{speakerNames[speaker] ?? speaker}</span>
              <button
                onClick={() => { setEditing(speaker); setValue(speakerNames[speaker] ?? '') }}
                className="text-text-3 hover:text-text-2 ml-auto"
              >
                <Pencil size={13} />
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
