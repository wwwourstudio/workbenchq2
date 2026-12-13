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
      accentHex: '#22D3EE',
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
      accentHex: '#818CF8',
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
        accentHex: '#3B82F6',
        accentRgb: '59, 130, 246',
        frameBgClass: 'bg-blue-500/14',
        frameBorderClass: 'border-blue-400/35',
        textColorClass: 'text-blue-300',
      };
    case 'quantinuum':
      return {
        key: 'quantinuum',
        companyName: 'Quantinuum',
        accentHex: '#A855F7',
        accentRgb: '168, 85, 247',
        frameBgClass: 'bg-purple-500/14',
        frameBorderClass: 'border-purple-400/35',
        textColorClass: 'text-purple-300',
      };
    case 'google_quantum':
      return {
        key: 'google_quantum',
        companyName: 'Google Quantum AI',
        accentHex: '#38BDF8',
        accentRgb: '56, 189, 248',
        frameBgClass: 'bg-sky-500/14',
        frameBorderClass: 'border-sky-400/35',
        textColorClass: 'text-sky-300',
      };
    case 'ionq':
      return {
        key: 'ionq',
        companyName: 'IonQ',
        accentHex: '#06B6D4',
        accentRgb: '6, 182, 212',
        frameBgClass: 'bg-cyan-500/14',
        frameBorderClass: 'border-cyan-400/35',
        textColorClass: 'text-cyan-300',
      };
    case 'quera':
      return {
        key: 'quera',
        companyName: 'QuEra Computing',
        accentHex: '#10B981',
        accentRgb: '16, 185, 129',
        frameBgClass: 'bg-emerald-500/14',
        frameBorderClass: 'border-emerald-400/35',
        textColorClass: 'text-emerald-300',
      };
    case 'rigetti':
      return {
        key: 'rigetti',
        companyName: 'Rigetti Computing',
        accentHex: '#14B8A6',
        accentRgb: '20, 184, 166',
        frameBgClass: 'bg-teal-500/14',
        frameBorderClass: 'border-teal-400/35',
        textColorClass: 'text-teal-300',
      };
    case 'iqm':
      return {
        key: 'iqm',
        companyName: 'IQM Quantum',
        accentHex: '#0EA5E9',
        accentRgb: '14, 165, 233',
        frameBgClass: 'bg-sky-500/14',
        frameBorderClass: 'border-sky-400/35',
        textColorClass: 'text-sky-300',
      };
    case 'pasqal':
      return {
        key: 'pasqal',
        companyName: 'Pasqal',
        accentHex: '#6366F1',
        accentRgb: '99, 102, 241',
        frameBgClass: 'bg-indigo-500/14',
        frameBorderClass: 'border-indigo-400/35',
        textColorClass: 'text-indigo-300',
      };
    case 'xanadu':
      return {
        key: 'xanadu',
        companyName: 'Xanadu Photonic',
        accentHex: '#F43F5E',
        accentRgb: '244, 63, 94',
        frameBgClass: 'bg-rose-500/14',
        frameBorderClass: 'border-rose-400/35',
        textColorClass: 'text-rose-300',
      };
    case 'dwave':
      return {
        key: 'dwave',
        companyName: 'D-Wave Quantum',
        accentHex: '#F59E0B',
        accentRgb: '245, 158, 11',
        frameBgClass: 'bg-amber-500/14',
        frameBorderClass: 'border-amber-400/35',
        textColorClass: 'text-amber-300',
      };
    case 'aws_braket':
      return {
        key: 'aws_braket',
        companyName: 'Amazon Braket',
        accentHex: '#FF9900',
        accentRgb: '255, 153, 0',
        frameBgClass: 'bg-orange-500/14',
        frameBorderClass: 'border-orange-400/35',
        textColorClass: 'text-orange-300',
      };
    default:
      return {
        key: 'workbenchq',
        companyName: 'WorkBenchQ',
        accentHex: '#FF5516',
        accentRgb: '255, 85, 22',
        frameBgClass: 'bg-[#FF5516]/14',
        frameBorderClass: 'border-[#FF5516]/35',
        textColorClass: 'text-[#FF8C5A]',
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
          <path d="M4 6h16M4 9.5h16M7 13h10M7 16.5h10M4 20h16" stroke="#60A5FA" strokeWidth="1.9" strokeLinecap="round" />
          <circle cx="12" cy="13" r="1.7" fill="#93C5FD" />
        </svg>
      );
    case 'quantinuum':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <ellipse cx="12" cy="12" rx="8.5" ry="4.4" transform="rotate(-28 12 12)" stroke="#C084FC" strokeWidth="1.75" />
          <ellipse cx="12" cy="12" rx="8.5" ry="4.4" transform="rotate(28 12 12)" stroke="#A855F7" strokeWidth="1.75" />
          <circle cx="12" cy="12" r="2.2" fill="#F3E8FF" />
        </svg>
      );
    case 'google_quantum':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M12 4.5L18.5 12L12 19.5L5.5 12Z" stroke="#38BDF8" strokeWidth="1.7" />
          <circle cx="12" cy="4.5" r="1.8" fill="#60A5FA" />
          <circle cx="18.5" cy="12" r="1.8" fill="#34D399" />
          <circle cx="12" cy="19.5" r="1.8" fill="#FBBF24" />
          <circle cx="5.5" cy="12" r="1.8" fill="#F87171" />
          <circle cx="12" cy="12" r="1.7" fill="#E0F2FE" />
        </svg>
      );
    case 'ionq':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="7.5" stroke="#22D3EE" strokeWidth="1.9" />
          <circle cx="12" cy="12" r="3" fill="#67E8F9" />
          <path d="M15.5 15.5L20 20" stroke="#06B6D4" strokeWidth="2.1" strokeLinecap="round" />
        </svg>
      );
    case 'quera':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M12 4L18.9 8V16L12 20L5.1 16V8L12 4Z" stroke="#34D399" strokeWidth="1.65" />
          <circle cx="12" cy="8.5" r="1.4" fill="#6EE7B7" />
          <circle cx="15" cy="13.8" r="1.4" fill="#6EE7B7" />
          <circle cx="9" cy="13.8" r="1.4" fill="#6EE7B7" />
        </svg>
      );
    case 'atom_computing':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <rect x="5" y="5" width="14" height="14" rx="3" stroke="#22D3EE" strokeWidth="1.6" />
          <circle cx="9" cy="9" r="1.5" fill="#67E8F9" />
          <circle cx="15" cy="9" r="1.5" fill="#60A5FA" />
          <circle cx="9" cy="15" r="1.5" fill="#60A5FA" />
          <circle cx="15" cy="15" r="1.5" fill="#67E8F9" />
        </svg>
      );
    case 'rigetti':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <rect x="4.5" y="4.5" width="6.5" height="6.5" rx="1.2" stroke="#2DD4BF" strokeWidth="1.7" />
          <rect x="13" y="4.5" width="6.5" height="6.5" rx="1.2" stroke="#2DD4BF" strokeWidth="1.7" />
          <rect x="4.5" y="13" width="6.5" height="6.5" rx="1.2" stroke="#2DD4BF" strokeWidth="1.7" />
          <rect x="13" y="13" width="6.5" height="6.5" rx="1.2" stroke="#5EEAD4" strokeWidth="1.7" />
          <path d="M11 7.8h2M11 16.2h2M7.8 11v2M16.2 11v2" stroke="#99F6E4" strokeWidth="1.6" />
        </svg>
      );
    case 'iqm':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M12 3.5L20 8V16L12 20.5L4 16V8L12 3.5Z" stroke="#38BDF8" strokeWidth="1.7" />
          <path d="M12 3.5V12M12 12L20 8M12 12L4 8M12 12V20.5" stroke="#7DD3FC" strokeWidth="1.35" />
        </svg>
      );
    case 'pasqal':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="7.5" stroke="#818CF8" strokeWidth="1.6" strokeDasharray="3 2.5" />
          <circle cx="8.5" cy="9" r="1.5" fill="#A5B4FC" />
          <circle cx="15.5" cy="9" r="1.5" fill="#A5B4FC" />
          <circle cx="12" cy="15.5" r="1.5" fill="#C7D2FE" />
        </svg>
      );
    case 'xanadu':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M5 7L19 17M19 7L5 17" stroke="#FB7185" strokeWidth="2" strokeLinecap="round" />
          <circle cx="12" cy="12" r="7.8" stroke="#F43F5E" strokeWidth="1.4" opacity="0.7" />
        </svg>
      );
    case 'psiquantum':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M12 4V20" stroke="#A5B4FC" strokeWidth="2" strokeLinecap="round" />
          <path d="M7 7.5C7 11 9.2 13 12 13C14.8 13 17 11 17 7.5" stroke="#818CF8" strokeWidth="2" strokeLinecap="round" />
          <circle cx="7" cy="7.5" r="1.5" fill="#C7D2FE" />
          <circle cx="17" cy="7.5" r="1.5" fill="#C7D2FE" />
        </svg>
      );
    case 'dwave':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path
            d="M3.5 14C6 8 8.5 8 11 12C13.5 16 16 16 20.5 8.5"
            stroke="#FBBF24"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <circle cx="11" cy="12" r="2" fill="#FDE68A" />
        </svg>
      );
    case 'aws_braket':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M7.5 6L4 12L7.5 18M16.5 6L20 12L16.5 18" stroke="#FDBA74" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="12" cy="12" r="2.2" fill="#FF9900" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <rect x="5" y="5" width="14" height="14" rx="3" stroke="#FF8C5A" strokeWidth="1.8" />
          <circle cx="12" cy="12" r="2.5" fill="#FF5516" />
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
