import { Delete, Eraser, Keyboard, Space, X } from 'lucide-react';

const INDEPENDENT_VOWELS = ['અ', 'આ', 'ઇ', 'ઈ', 'ઉ', 'ઊ', 'એ', 'ઐ', 'ઓ', 'ઔ', 'અં', 'અઃ'];
const MATRAS = ['ા', 'િ', 'ી', 'ુ', 'ૂ', 'ે', 'ૈ', 'ો', 'ૌ', 'ં', 'ઃ', '્'];
const CONSONANTS = [
  'ક', 'ખ', 'ગ', 'ઘ', 'ચ', 'છ', 'જ', 'ઝ',
  'ટ', 'ઠ', 'ડ', 'ઢ', 'ણ', 'ત', 'થ', 'દ',
  'ધ', 'ન', 'પ', 'ફ', 'બ', 'ભ', 'મ', 'ય',
  'ર', 'લ', 'વ', 'શ', 'ષ', 'સ', 'હ', 'ળ',
  'ક્ષ', 'જ્ઞ',
];

const GUJARATI_FONT_STYLE = { fontFamily: "'Noto Sans Gujarati', 'Shruti', sans-serif" };

export default function GujaratiKeyboardPopover({
  open,
  onClose,
  onInsert,
  onBackspace,
  onClear,
}) {
  if (!open) return null;

  const preventBlur = (e) => {
    e.preventDefault();
  };

  return (
    <div
      role="dialog"
      aria-label="Gujarati Virtual Keyboard"
      style={GUJARATI_FONT_STYLE}
      className="absolute right-0 top-full mt-1.5 z-40 w-[336px] sm:w-[368px] rounded-xl border border-slate-200 bg-white shadow-xl p-3 space-y-2.5"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-100 pb-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
          <Keyboard className="w-3.5 h-3.5 text-indigo-600" />
          <span>Gujarati Keyboard (ગુજરાતી કીબોર્ડ)</span>
        </div>
        <button
          type="button"
          onMouseDown={preventBlur}
          onClick={onClose}
          className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
          aria-label="Close Gujarati keyboard"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Vowels & Matras */}
      <div className="space-y-1.5">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
          Vowels &amp; Matras (સ્વર / માત્રા)
        </p>
        <div className="grid grid-cols-6 gap-1">
          {INDEPENDENT_VOWELS.map((ch) => (
            <button
              key={ch}
              type="button"
              onMouseDown={preventBlur}
              onClick={() => onInsert(ch)}
              className="h-7 rounded border border-slate-200 bg-slate-50 text-sm font-medium text-slate-900 hover:bg-indigo-50 hover:border-indigo-300 hover:text-indigo-700 active:bg-indigo-100 transition cursor-pointer"
            >
              {ch}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-6 gap-1">
          {MATRAS.map((ch) => (
            <button
              key={ch}
              type="button"
              onMouseDown={preventBlur}
              onClick={() => onInsert(ch)}
              title={ch === '્' ? 'Halant / Virama (્)' : ch}
              className="h-7 rounded border border-indigo-100 bg-indigo-50/60 text-sm font-semibold text-indigo-900 hover:bg-indigo-100 hover:border-indigo-300 active:bg-indigo-200 transition cursor-pointer"
            >
              {ch === '્' ? '્' : `ક${ch}`.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {/* Consonants */}
      <div className="space-y-1.5">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
          Consonants (વ્યંજન)
        </p>
        <div className="grid grid-cols-8 gap-1">
          {CONSONANTS.map((ch) => (
            <button
              key={ch}
              type="button"
              onMouseDown={preventBlur}
              onClick={() => onInsert(ch)}
              className="h-7 rounded border border-slate-200 bg-white text-sm font-medium text-slate-900 hover:bg-indigo-50 hover:border-indigo-300 hover:text-indigo-700 active:bg-indigo-100 transition cursor-pointer"
            >
              {ch}
            </button>
          ))}
        </div>
      </div>

      {/* Controls */}
      <div className="flex items-center gap-1.5 pt-1.5 border-t border-slate-100">
        <button
          type="button"
          onMouseDown={preventBlur}
          onClick={() => onInsert(' ')}
          className="flex-1 h-7 inline-flex items-center justify-center gap-1 rounded border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700 hover:bg-slate-100 transition cursor-pointer"
        >
          <Space className="w-3.5 h-3.5" />
          Space
        </button>
        <button
          type="button"
          onMouseDown={preventBlur}
          onClick={onBackspace}
          className="h-7 px-2.5 inline-flex items-center justify-center gap-1 rounded border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700 hover:bg-slate-100 transition cursor-pointer"
        >
          <Delete className="w-3.5 h-3.5" />
          Backspace
        </button>
        <button
          type="button"
          onMouseDown={preventBlur}
          onClick={onClear}
          className="h-7 px-2.5 inline-flex items-center justify-center gap-1 rounded border border-rose-200 bg-rose-50 text-xs font-medium text-rose-700 hover:bg-rose-100 transition cursor-pointer"
        >
          <Eraser className="w-3.5 h-3.5" />
          Clear
        </button>
      </div>
    </div>
  );
}
