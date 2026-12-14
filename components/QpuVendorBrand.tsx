import React from 'react';
import type { QpuCatalogSystem, QpuProviderId } from '../types/workbench';

export interface QpuVendorBrandMeta {
  key: string;
  companyName: string;
  accentHex: string;
  accentRgb: string;
  frameBgClass: string;
  frameBorderClass: string;
  textColorClass: string;
}

export function getVendorBrandMeta(
  systemOrProvider: Pick<QpuCatalogSystem, 'id' | 'providerId' | 'vendorName'> | QpuProviderId,
): QpuVendorBrandMeta {
  const providerId =
    typeof systemOrProvider === 'string' ? systemOrProvider : systemOrProvider.providerId;
  const sysId = typeof systemOrProvider === 'string' ? '' : systemOrProvider.id;

  if (sysId.startsWith('atom_')) {
    return {
      key: 'atom_computing',
      companyName: 'Atom Computing · Microsoft',
      accentHex: '#B8BDC5',
      accentRgb: '34, 211, 238',
      frameBgClass: 'bg-cyan-500/12',
      frameBorderClass: 'border-cyan-400/35',
      textColorClass: 'text-cyan-300',
    };
  }

  if (sysId.startsWith('psiquantum_')) {
    return {
      key: 'psiquantum',
      companyName: 'PsiQuantum',
      accentHex: '#9499A0',
      accentRgb: '129, 140, 248',
      frameBgClass: 'bg-indigo-500/12',
      frameBorderClass: 'border-indigo-400/35',
      textColorClass: 'text-indigo-300',
    };
  }

  switch (providerId) {
    case 'ibm':
      return {
        key: 'ibm',
        companyName: 'IBM Quantum',
        accentHex: '#83878F',
        accentRgb: '59, 130, 246',
        frameBgClass: 'bg-blue-500/14',
        frameBorderClass: 'border-blue-400/35',
        textColorClass: 'text-blue-300',
      };
    case 'quantinuum':
      return {
        key: 'quantinuum',
        companyName: 'Quantinuum',
        accentHex: '#848890',
        accentRgb: '168, 85, 247',
        frameBgClass: 'bg-purple-500/14',
        frameBorderClass: 'border-purple-400/35',
        textColorClass: 'text-purple-300',
      };
    case 'google_quantum':
      return {
        key: 'google_quantum',
        companyName: 'Google Quantum AI',
        accentHex: '#ABAFB7',
        accentRgb: '56, 189, 248',
        frameBgClass: 'bg-sky-500/14',
        frameBorderClass: 'border-sky-400/35',
        textColorClass: 'text-sky-300',
      };
    case 'ionq':
      return {
        key: 'ionq',
        companyName: 'IonQ',
        accentHex: '#9FA3AB',
        accentRgb: '6, 182, 212',
        frameBgClass: 'bg-cyan-500/14',
        frameBorderClass: 'border-cyan-400/35',
        textColorClass: 'text-cyan-300',
      };
    case 'quera':
      return {
        key: 'quera',
        companyName: 'QuEra Computing',
        accentHex: '#83A793',
        accentRgb: '16, 185, 129',
        frameBgClass: 'bg-emerald-500/14',
        frameBorderClass: 'border-emerald-400/35',
        textColorClass: 'text-emerald-300',
      };
    case 'rigetti':
      return {
        key: 'rigetti',
        companyName: 'Rigetti Computing',
        accentHex: '#9BA0A7',
        accentRgb: '20, 184, 166',
        frameBgClass: 'bg-teal-500/14',
        frameBorderClass: 'border-teal-400/35',
        textColorClass: 'text-teal-300',
      };
    case 'iqm':
      return {
        key: 'iqm',
        companyName: 'IQM Quantum',
        accentHex: '#959AA1',
        accentRgb: '14, 165, 233',
        frameBgClass: 'bg-sky-500/14',
        frameBorderClass: 'border-sky-400/35',
        textColorClass: 'text-sky-300',
      };
    case 'pasqal':
      return {
        key: 'pasqal',
        companyName: 'Pasqal',
        accentHex: '#787C83',
        accentRgb: '99, 102, 241',
        frameBgClass: 'bg-indigo-500/14',
        frameBorderClass: 'border-indigo-400/35',
        textColorClass: 'text-indigo-300',
      };
    case 'xanadu':
      return {
        key: 'xanadu',
        companyName: 'Xanadu Photonic',
        accentHex: '#B77C79',
        accentRgb: '244, 63, 94',
        frameBgClass: 'bg-rose-500/14',
        frameBorderClass: 'border-rose-400/35',
        textColorClass: 'text-rose-300',
      };
    case 'dwave':
      return {
        key: 'dwave',
        companyName: 'D-Wave Quantum',
        accentHex: '#ff6e30',
        accentRgb: '245, 158, 11',
        frameBgClass: 'bg-amber-500/14',
        frameBorderClass: 'border-amber-400/35',
        textColorClass: 'text-amber-300',
      };
    case 'aws_braket':
      return {
        key: 'aws_braket',
        companyName: 'Amazon Braket',
        accentHex: '#D5AA93',
        accentRgb: '255, 153, 0',
        frameBgClass: 'bg-orange-500/14',
        frameBorderClass: 'border-orange-400/35',
        textColorClass: 'text-orange-300',
      };
    default:
      return {
        key: 'workbenchq',
        companyName: 'WorkBenchQ',
        accentHex: '#ff4d00',
        accentRgb: '255, 85, 22',
        frameBgClass: 'bg-tint',
        frameBorderClass: 'border-line-strong',
        textColorClass: 'text-emphasis',
      };
  }
}

interface QpuVendorLogoProps {
  system?: Pick<QpuCatalogSystem, 'id' | 'providerId' | 'vendorName'>;
  providerId?: QpuProviderId;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

const VendorMarkSvg: React.FC<{ brandKey: string; className?: string }> = ({
  brandKey,
  className = 'h-4.5 w-4.5',
}) => {
  switch (brandKey) {
    case 'ibm':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M4 6h16M4 9.5h16M7 13h10M7 16.5h10M4 20h16" stroke="#9EA3AA" strokeWidth="1.9" strokeLinecap="round" />
          <circle cx="12" cy="13" r="1.7" fill="#BCC1C9" />
        </svg>
      );
    case 'quantinuum':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <ellipse cx="12" cy="12" rx="8.5" ry="4.4" transform="rotate(-28 12 12)" stroke="#A1A5AD" strokeWidth="1.75" />
          <ellipse cx="12" cy="12" rx="8.5" ry="4.4" transform="rotate(28 12 12)" stroke="#848890" strokeWidth="1.75" />
          <circle cx="12" cy="12" r="2.2" fill="#F3E8FF" />
        </svg>
      );
    case 'google_quantum':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M12 4.5L18.5 12L12 19.5L5.5 12Z" stroke="#ABAFB7" strokeWidth="1.7" />
          <circle cx="12" cy="4.5" r="1.8" fill="#9EA3AA" />
          <circle cx="18.5" cy="12" r="1.8" fill="#9ABFAA" />
          <circle cx="12" cy="19.5" r="1.8" fill="#ff9c6e" />
          <circle cx="5.5" cy="12" r="1.8" fill="#C19780" />
          <circle cx="12" cy="12" r="1.7" fill="#E0F2FE" />
        </svg>
      );
    case 'ionq':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="7.5" stroke="#B8BDC5" strokeWidth="1.9" />
          <circle cx="12" cy="12" r="3" fill="#CCD1D9" />
          <path d="M15.5 15.5L20 20" stroke="#9FA3AB" strokeWidth="2.1" strokeLinecap="round" />
        </svg>
      );
    case 'quera':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M12 4L18.9 8V16L12 20L5.1 16V8L12 4Z" stroke="#9ABFAA" strokeWidth="1.65" />
          <circle cx="12" cy="8.5" r="1.4" fill="#B1D7C1" />
          <circle cx="15" cy="13.8" r="1.4" fill="#B1D7C1" />
          <circle cx="9" cy="13.8" r="1.4" fill="#B1D7C1" />
        </svg>
      );
    case 'atom_computing':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <rect x="5" y="5" width="14" height="14" rx="3" stroke="#B8BDC5" strokeWidth="1.6" />
          <circle cx="9" cy="9" r="1.5" fill="#CCD1D9" />
          <circle cx="15" cy="9" r="1.5" fill="#9EA3AA" />
          <circle cx="9" cy="15" r="1.5" fill="#9EA3AA" />
          <circle cx="15" cy="15" r="1.5" fill="#CCD1D9" />
        </svg>
      );
    case 'rigetti':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <rect x="4.5" y="4.5" width="6.5" height="6.5" rx="1.2" stroke="#B4B9C1" strokeWidth="1.7" />
          <rect x="13" y="4.5" width="6.5" height="6.5" rx="1.2" stroke="#B4B9C1" strokeWidth="1.7" />
          <rect x="4.5" y="13" width="6.5" height="6.5" rx="1.2" stroke="#B4B9C1" strokeWidth="1.7" />
          <rect x="13" y="13" width="6.5" height="6.5" rx="1.2" stroke="#CBD0D7" strokeWidth="1.7" />
          <path d="M11 7.8h2M11 16.2h2M7.8 11v2M16.2 11v2" stroke="#CCD1D9" strokeWidth="1.6" />
        </svg>
      );
    case 'iqm':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M12 3.5L20 8V16L12 20.5L4 16V8L12 3.5Z" stroke="#ABAFB7" strokeWidth="1.7" />
          <path d="M12 3.5V12M12 12L20 8M12 12L4 8M12 12V20.5" stroke="#C2C7CF" strokeWidth="1.35" />
        </svg>
      );
    case 'pasqal':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="7.5" stroke="#9499A0" strokeWidth="1.6" strokeDasharray="3 2.5" />
          <circle cx="8.5" cy="9" r="1.5" fill="#B5B9C1" />
          <circle cx="15.5" cy="9" r="1.5" fill="#B5B9C1" />
          <circle cx="12" cy="15.5" r="1.5" fill="#CCD1D9" />
        </svg>
      );
    case 'xanadu':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M5 7L19 17M19 7L5 17" stroke="#CF928F" strokeWidth="2" strokeLinecap="round" />
          <circle cx="12" cy="12" r="7.8" stroke="#B77C79" strokeWidth="1.4" opacity="0.7" />
        </svg>
      );
    case 'psiquantum':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M12 4V20" stroke="#B5B9C1" strokeWidth="2" strokeLinecap="round" />
          <path d="M7 7.5C7 11 9.2 13 12 13C14.8 13 17 11 17 7.5" stroke="#9499A0" strokeWidth="2" strokeLinecap="round" />
          <circle cx="7" cy="7.5" r="1.5" fill="#CCD1D9" />
          <circle cx="17" cy="7.5" r="1.5" fill="#CCD1D9" />
        </svg>
      );
    case 'dwave':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path
            d="M3.5 14C6 8 8.5 8 11 12C13.5 16 16 16 20.5 8.5"
            stroke="#ff9c6e"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <circle cx="11" cy="12" r="2" fill="#B6DCC6" />
        </svg>
      );
    case 'aws_braket':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M7.5 6L4 12L7.5 18M16.5 6L20 12L16.5 18" stroke="#ff9c6e" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="12" cy="12" r="2.2" fill="#D5AA93" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <rect x="5" y="5" width="14" height="14" rx="3" stroke="#ff6e30" strokeWidth="1.8" />
          <circle cx="12" cy="12" r="2.5" fill="#ff4d00" />
        </svg>
      );
  }
};

export const QpuVendorLogo: React.FC<QpuVendorLogoProps> = ({
  system,
  providerId,
  size = 'md',
  className = '',
}) => {
  const brand = getVendorBrandMeta(system ?? providerId ?? 'local_wgpu');

  if (size === 'xs') {
    return (
      <span
        className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border ${brand.frameBorderClass} ${brand.frameBgClass} ${className}`}
        title={brand.companyName}
      >
        <VendorMarkSvg brandKey={brand.key} className="h-3.5 w-3.5" />
      </span>
    );
  }

  if (size === 'sm') {
    return (
      <span
        className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border ${brand.frameBorderClass} ${brand.frameBgClass} ${className}`}
        title={brand.companyName}
      >
        <VendorMarkSvg brandKey={brand.key} className="h-4 w-4" />
      </span>
    );
  }

  return (
    <span
      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] ${brand.frameBorderClass} ${brand.frameBgClass} ${className}`}
      title={brand.companyName}
    >
      <VendorMarkSvg brandKey={brand.key} className="h-5 w-5" />
    </span>
  );
};
