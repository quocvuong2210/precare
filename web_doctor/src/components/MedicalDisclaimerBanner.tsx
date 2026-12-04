import React from 'react';
import { ShieldAlert } from 'lucide-react';
import { useSettings } from '../context/SettingsContext';
import { enforceMandatoryDisclaimer } from '../lib/clinicalSafety';

interface MedicalDisclaimerBannerProps {
  className?: string;
  compact?: boolean;
}

export const MedicalDisclaimerBanner: React.FC<MedicalDisclaimerBannerProps> = ({
  className = '',
  compact = false,
}) => {
  const { preferences } = useSettings();
  const isEn = preferences.language === 'en';
  const disclaimerText = enforceMandatoryDisclaimer(null, isEn);

  return (
    <div
      role="note"
      data-testid="mandatory-medical-disclaimer"
      aria-label={isEn ? 'Medical Disclaimer' : 'Lưu ý y khoa bắt buộc'}
      className={`flex items-start gap-2.5 rounded-xl border border-amber-200/80 bg-amber-50/70 text-amber-950 ${
        compact ? 'px-3 py-2 text-[11px]' : 'px-4 py-3 text-xs'
      } ${className}`}
    >
      <ShieldAlert
        className={`${compact ? 'h-3.5 w-3.5 mt-0.5' : 'h-4 w-4 mt-0.5'} shrink-0 text-amber-700`}
        aria-hidden="true"
      />
      <p className="leading-relaxed font-medium">{disclaimerText}</p>
    </div>
  );
};
