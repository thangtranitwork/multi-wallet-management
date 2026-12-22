'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface NeoSelectOption {
  value: string;
  label: string;
  color?: string;
  hint?: string;
}

interface NeoSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: NeoSelectOption[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

export function NeoSelect({
  value,
  onChange,
  options,
  placeholder = 'Chọn...',
  disabled = false,
  className = '',
}: NeoSelectProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  return (
    <div ref={containerRef} className={`relative w-full ${className}`}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-sm font-semibold rounded-2xl border transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
          open
            ? 'bg-white border-[#7C3AED] ring-2 ring-[#7C3AED]/15 shadow-sm'
            : 'bg-[#F1F4F8] border-transparent hover:bg-[#E9EDF4]'
        }`}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="flex items-center gap-2 min-w-0 truncate">
          {selected?.color && (
            <span
              className="w-3 h-3 rounded-full shrink-0"
              style={{ backgroundColor: selected.color }}
            />
          )}
          <span className={`truncate ${selected ? 'text-[#161822]' : 'text-slate-400'}`}>
            {selected ? selected.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={`w-4 h-4 shrink-0 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`}
          strokeWidth={2.25}
        />
      </button>

      {open && (
        <ul
          role="listbox"
          className="absolute left-0 right-0 mt-1.5 z-50 max-h-60 overflow-y-auto bg-white border border-slate-100 rounded-2xl shadow-[0_14px_34px_-8px_rgba(31,21,66,0.16)] p-1.5 space-y-0.5"
        >
          {options.length === 0 ? (
            <li className="px-3 py-2 text-xs font-medium text-slate-500">Không có lựa chọn</li>
          ) : (
            options.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <li key={opt.value} role="option" aria-selected={isSelected}>
                  <button
                    type="button"
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-sm rounded-xl transition cursor-pointer ${
                      isSelected
                        ? 'bg-[#EDE9FE] text-[#351C6A] font-bold'
                        : 'font-medium text-slate-700 hover:bg-[#F5F7FB]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {opt.color && (
                        <span
                          className="w-3 h-3 rounded-full shrink-0"
                          style={{ backgroundColor: opt.color }}
                        />
                      )}
                      <span className="truncate">{opt.label}</span>
                      {opt.hint && (
                        <span className="text-xs font-medium text-gray-500 truncate">
                          {opt.hint}
                        </span>
                      )}
                    </span>
                    {isSelected && <Check className="w-4 h-4 shrink-0" strokeWidth={3} />}
                  </button>
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}
