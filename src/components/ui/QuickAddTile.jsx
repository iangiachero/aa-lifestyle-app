import React from 'react';
import { Plus } from 'lucide-react';

// One Quick Add block: photo on the left, label on the right.
//
// The label used to share its row with the icon beside a fixed ~90px photo,
// which left about 45px for the word on a 375pt phone. With Android's or iOS's
// larger text settings "Personal" or "School" got cut off mid-word. Now the
// photo takes a share of the tile instead of a fixed width, the icon and + sit
// on the top row, and the label gets the full width of the text column below
// them, wrapping onto more lines before it would ever be clipped.
export default function QuickAddTile({ image, label, icon: Icon, iconColor = 'var(--app-gold)', onClick, labelClassName = '', style }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-stretch rounded-xl overflow-hidden transition-all active:scale-95 text-left min-w-0"
      style={{
        backgroundColor: 'rgba(201,169,98,0.06)',
        border: '1px solid rgba(201,169,98,0.30)',
        minHeight: 'clamp(72px, 21vw, 90px)',
        ...style,
      }}
    >
      <div className="flex-shrink-0 overflow-hidden" style={{ width: '33%', maxWidth: 90 }}>
        <img
          src={image}
          alt={label}
          loading="eager"
          decoding="async"
          className="w-full h-full object-cover"
          onError={(e) => { e.currentTarget.style.display = 'none'; }}
        />
      </div>
      <div className="flex-1 min-w-0 flex flex-col justify-between gap-1 pl-2 pr-1.5 py-2">
        <div className="flex items-center justify-between">
          {Icon && <Icon className="w-3.5 h-3.5 flex-shrink-0" style={{ color: iconColor }} strokeWidth={1.5} />}
          <Plus className="w-4 h-4 flex-shrink-0 ml-auto" style={{ color: 'var(--app-gold)' }} strokeWidth={1.5} />
        </div>
        <span
          className={`text-xs leading-tight text-[color:var(--app-text)] line-clamp-3 ${labelClassName}`}
          style={{ overflowWrap: 'anywhere', hyphens: 'auto' }}
        >
          {label}
        </span>
      </div>
    </button>
  );
}
