/**
 * A row of pressed/unpressed buttons in the look of `CabinetFilters`, for the
 * P4 pages' own switches (history mode, Solo/Duos, run order). P1's private
 * `Segmented` in CabinetParts.tsx renders the same markup.
 */
export function CabinetSegmented<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: ReadonlyArray<{ value: T; label: string }>; onChange: (value: T) => void;
}) {
  return (
    <div className="player-cabinet-segmented" role="group" aria-label={label}>
      {options.map(option => (
        <button key={option.value} type="button" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>{option.label}</button>
      ))}
    </div>
  );
}
