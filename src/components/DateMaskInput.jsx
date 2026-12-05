import { forwardRef, useEffect, useState } from 'react';

export function isoToDisplayDate(iso) {
  if (!iso || typeof iso !== 'string') return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!match) return '';
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function displayDateToIso(display) {
  if (!display || typeof display !== 'string') return null;
  const cleaned = display.trim();
  if (!cleaned || cleaned === '--/--/----') return null;

  const match = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(cleaned);
  if (!match) return null;

  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }

  const dd = String(day).padStart(2, '0');
  const mm = String(month).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

const DateMaskInput = forwardRef(function DateMaskInput(
  { value, onChange, onKeyDown, onBlur, disabled, readOnly, className = '', id, name },
  ref
) {
  const [text, setText] = useState(() => isoToDisplayDate(value));

  useEffect(() => {
    setText(isoToDisplayDate(value));
  }, [value]);

  const handleChange = (e) => {
    const raw = e.target.value;
    const filtered = raw.replace(/[^0-9/-]/g, '').slice(0, 10);
    setText(filtered);

    if (!filtered.trim()) {
      onChange(null);
      return;
    }

    const parsed = displayDateToIso(filtered);
    if (parsed) {
      onChange(parsed);
    }
  };

  const handleBlur = (e) => {
    if (!text.trim()) {
      onChange(null);
    } else {
      const parsed = displayDateToIso(text);
      if (parsed) {
        setText(isoToDisplayDate(parsed));
        onChange(parsed);
      } else {
        setText(isoToDisplayDate(value));
      }
    }
    if (onBlur) onBlur(e);
  };

  return (
    <input
      ref={ref}
      id={id}
      name={name}
      type="text"
      inputMode="numeric"
      value={text}
      placeholder="DD/MM/YYYY"
      disabled={disabled}
      readOnly={readOnly}
      onChange={handleChange}
      onBlur={handleBlur}
      onKeyDown={onKeyDown}
      className={className}
      autoComplete="off"
    />
  );
});

export default DateMaskInput;
