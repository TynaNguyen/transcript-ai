interface ChoiceButtonsProps<T> {
  options: { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
  size?: 'normal' | 'small'
}

/** A row of toggle buttons where exactly one option is selected */
export default function ChoiceButtons<T extends string | number | null>({
  options, value, onChange, size = 'normal',
}: ChoiceButtonsProps<T>) {
  const padding = size === 'small' ? 'px-2.5 py-1' : 'px-3 py-1.5'
  return (
    <div className="flex gap-2 flex-wrap">
      {options.map((opt) => (
        <button
          key={String(opt.value ?? 'none')}
          onClick={() => onChange(opt.value)}
          className={`${padding} rounded-md text-small font-medium border transition-colors ${
            value === opt.value
              ? 'bg-primary text-white border-primary'
              : 'border-border text-text-2 hover:text-text hover:border-border-2'
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  )
}
