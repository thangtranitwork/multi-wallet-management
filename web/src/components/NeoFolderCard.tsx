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
  tabColor = '#22C55E',
  tabTextColor = '#000000',
  bgColor = '#FFFFFF',
  className = '',
  children,
}: NeoFolderCardProps) {
  return (
    <div className={`relative ${tabLabel ? 'mt-3.5' : ''}`}>
      {tabLabel && (
        <div
          className="inline-block ml-3.5 px-3 py-0.5 border-2 border-b-0 border-black rounded-t-xl text-[11px] font-black uppercase tracking-wide relative z-10"
          style={{ backgroundColor: tabColor, color: tabTextColor }}
        >
          {tabLabel}
        </div>
      )}
      <div
        className={`border-[2.5px] border-black rounded-2xl shadow-[4px_4px_0_#000] p-4 sm:p-5 ${className}`}
        style={{ backgroundColor: bgColor }}
      >
        {children}
      </div>
    </div>
  );
}
