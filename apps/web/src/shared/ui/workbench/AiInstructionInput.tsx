import './aiInstructionInput.css';

export function AiInstructionInput({ label, value, onChange, placeholder, rows = 5, disabled = false }: {
  label: string; value: string; onChange: (value: string) => void;
  placeholder?: string; rows?: number; disabled?: boolean;
}) {
  return <label className="profile-ai-input">
    <span>{label}</span>
    <textarea aria-label={label} value={value} onChange={(event) => onChange(event.currentTarget.value)}
      placeholder={placeholder} rows={rows} disabled={disabled} />
  </label>;
}
