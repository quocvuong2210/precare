import React from 'react';
import precareIcon from '../assets/precare-icon.png';

interface PreCareLogoProps {
  variant?: 'light' | 'dark' | 'simple';
  size?: 'sm' | 'md' | 'lg';
  subtitle?: string;
  className?: string;
  onClick?: () => void;
}

export const PreCareLogo: React.FC<PreCareLogoProps> = ({
  variant = 'light',
  size = 'md',
  subtitle,
  className = '',
  onClick,
}) => {
  const isDark = variant === 'dark';

  const iconSize = size === 'sm' ? 30 : size === 'lg' ? 48 : 40;
  const textSize = size === 'sm' ? 'text-sm' : size === 'lg' ? 'text-2xl' : 'text-lg';
  const subtextSize = size === 'sm' ? 'text-[8px]' : size === 'lg' ? 'text-[11px]' : 'text-[9.5px]';

  return (
    <div
      onClick={onClick}
      className={`inline-flex items-center gap-2.5 select-none ${onClick ? 'cursor-pointer' : ''} ${className}`}
    >
      <img
        src={precareIcon}
        alt="PreCare Logo"
        style={{ width: iconSize, height: iconSize }}
        className="rounded-xl object-contain shrink-0 drop-shadow-xs"
      />

      {variant !== 'simple' && (
        <div className="flex flex-col text-left">
          <span
            className={`${textSize} font-bold leading-none tracking-tight ${
              isDark ? 'text-white' : 'text-slate-900'
            }`}
          >
            PreCare
          </span>
          {Boolean(subtitle) && (
            <span
              className={`${subtextSize} font-semibold uppercase tracking-[0.08em] leading-tight mt-1 ${
                isDark ? 'text-slate-400' : 'text-slate-500'
              }`}
            >
              {subtitle}
            </span>
          )}
        </div>
      )}
    </div>
  );
};

export default PreCareLogo;
