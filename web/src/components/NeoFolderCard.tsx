import React from 'react';

interface NeoFolderCardProps {
  tabLabel?: string;
  tabColor?: string;
  tabTextColor?: string;
  bgColor?: string;
  className?: string;
  children: React.ReactNode;
}

export function NeoFolderCard({
  tabLabel,
  tabColor = '#EDE9FE',
  tabTextColor = '#351C6A',
  bgColor = '#FFFFFF',
  className = '',
  children,
}: NeoFolderCardProps) {
  return (
    <div
      className={`rounded-[26px] border border-slate-200/70 shadow-[0_12px_32px_-10px_rgba(31,21,66,0.08),0_2px_8px_-2px_rgba(31,21,66,0.04)] p-4 sm:p-5 ${className}`}
      style={{ backgroundColor: bgColor }}
    >
      {tabLabel && (
        <div className="mb-3">
          <span
            className="inline-flex items-center px-3 py-1 rounded-full text-[11px] font-bold tracking-wide"
            style={{ backgroundColor: tabColor, color: tabTextColor }}
          >
            {tabLabel}
          </span>
        </div>
      )}
      {children}
    </div>
  );
}
