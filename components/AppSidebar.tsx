import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Box,
  BrainCircuit,
  Code2,
  Cpu,
  Gem,
  History,
  Loader2,
  LogIn,
  LogOut,
  MessageSquare,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import { NavTab } from '../types/workbench';

interface AppSidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  isSignedIn: boolean;
  onSignOut: () => void;
  onOpenAuth: () => void;
  wikiPaperCount?: number;
  syncedQpuCount?: number;
  releaseCount?: number;
  researchRunning?: boolean;
}

interface SidebarNavItem {
  id: NavTab;
  label: string;
  shortLabel: string;
  shortcutDigit: string;
  icon: React.ComponentType<{ className?: string }>;
  group: 'Knowledge' | 'Quantum Compute' | 'Agents & Proof';
}

const RAIL_GROUPS: Array<{
  name: SidebarNavItem['group'];
  items: SidebarNavItem[];
}> = [
  {
    name: 'Knowledge',
    items: [
      { id: 'chat', label: 'Chat', shortLabel: 'Chat', shortcutDigit: '1', icon: MessageSquare, group: 'Knowledge' },
      { id: 'overview', label: 'Knowledge Studio', shortLabel: 'Knowledge', shortcutDigit: '2', icon: BookOpen, group: 'Knowledge' },
      { id: 'kernels', label: 'Kernels of Truth', shortLabel: 'Kernels', shortcutDigit: '0', icon: Gem, group: 'Knowledge' },
    ],
  },
  {
    name: 'Quantum Compute',
    items: [
      { id: 'qpus', label: 'Hardware & Matchmaker', shortLabel: 'QPUs', shortcutDigit: '3', icon: Cpu, group: 'Quantum Compute' },
      { id: 'compiler', label: 'Compiler & QIR', shortLabel: 'Compiler', shortcutDigit: '4', icon: Code2, group: 'Quantum Compute' },
      { id: 'mesh', label: 'Mesh & FTQC Scale', shortLabel: 'Mesh', shortcutDigit: '5', icon: Network, group: 'Quantum Compute' },
      { id: 'viewport', label: '4D Lattice Viewport', shortLabel: '4D View', shortcutDigit: '6', icon: Box, group: 'Quantum Compute' },
    ],
  },
  {
    name: 'Agents & Proof',
    items: [
      { id: 'neural', label: 'Neural Engine', shortLabel: 'JEPA', shortcutDigit: '7', icon: BrainCircuit, group: 'Agents & Proof' },
      { id: 'audit', label: 'Audit, Sweeps & CLI', shortLabel: 'Audit', shortcutDigit: '8', icon: ShieldCheck, group: 'Agents & Proof' },
      { id: 'releases', label: 'Releases & Backups', shortLabel: 'Releases', shortcutDigit: '9', icon: History, group: 'Agents & Proof' },
    ],
  },
];

const FLAT_RAIL_ITEMS: SidebarNavItem[] = RAIL_GROUPS.flatMap((g) => g.items);

const SIDEBAR_PREF_KEY = 'workbench_sidebar_expanded_v1';

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

export const AppSidebar: React.FC<AppSidebarProps> = ({
  activeTab,
  onSelectTab,
  isSignedIn,
  onSignOut,
  onOpenAuth,
  wikiPaperCount,
  syncedQpuCount,
  releaseCount,
  researchRunning = false,
}) => {
  const [expanded, setExpanded] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(SIDEBAR_PREF_KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_PREF_KEY, expanded ? '1' : '0');
    } catch {
      // ignore storage quota errors
    }
  }, [expanded]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableElement(e.target)) return;

      if (e.key === '[' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setExpanded((prev) => !prev);
        return;
      }

      if (e.altKey && !e.metaKey && !e.ctrlKey) {
        const match = FLAT_RAIL_ITEMS.find((item) => item.shortcutDigit === e.key);
        if (match) {
          e.preventDefault();
          onSelectTab(match.id);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onSelectTab]);

  const [activeTooltip, setActiveTooltip] = useState<string | null>(null);
  const mobileItemRefs = useRef<Partial<Record<NavTab, HTMLButtonElement | null>>>({});

  // Dismiss any open sidebar tooltip whenever route changes, sidebar expands, or Escape is pressed
  useEffect(() => {
    setActiveTooltip(null);
  }, [activeTab, expanded]);

  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveTooltip(null);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, []);

  useEffect(() => {
    const activeEl = mobileItemRefs.current[activeTab];
    if (activeEl && typeof window !== 'undefined' && window.innerWidth < 768) {
      activeEl.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
    }
  }, [activeTab]);

  const getNumericCue = (id: NavTab): number | null => {
    if (id === 'overview' && typeof wikiPaperCount === 'number' && wikiPaperCount > 0) {
      return wikiPaperCount;
    }
    if (id === 'mesh' && typeof syncedQpuCount === 'number' && syncedQpuCount > 0) {
      return syncedQpuCount;
    }
    if (id === 'releases' && typeof releaseCount === 'number' && releaseCount > 0) {
      return releaseCount;
    }
    return null;
  };

  const tooltipBind = (id: string) => ({
    onMouseEnter: () => {
      if (!expanded) setActiveTooltip(id);
    },
    onMouseLeave: () => {
      setActiveTooltip((curr) => (curr === id ? null : curr));
    },
    onFocus: (e: React.FocusEvent<HTMLButtonElement>) => {
      if (!expanded && e.currentTarget.matches(':focus-visible')) {
        setActiveTooltip(id);
      }
    },
    onBlur: () => {
      setActiveTooltip((curr) => (curr === id ? null : curr));
    },
  });

  return (
    <>
      {/* Desktop expandable grouped navigation rail — sticky z-40 lifts above Mesh/WebGL canvases */}
      <aside
        aria-label="Workspace navigation"
        onMouseLeave={() => setActiveTooltip(null)}
        className={`hidden md:flex sticky top-[58px] z-40 h-[calc(100vh-58px)] shrink-0 flex-col justify-between border-r border-white/[0.08] bg-[#13151A]/95 py-2.5 backdrop-blur-md transition-[width] duration-150 ${
          expanded ? 'w-[232px] px-2.5' : 'w-14 items-center px-2'
        }`}
      >
        <div className="flex flex-col gap-2 overflow-visible">
          {/* Expand / Collapse rail control */}
          <div className={`flex items-center ${expanded ? 'justify-between px-1.5 pb-1' : 'justify-center pb-1'}`}>
            {expanded && (
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#787E8F]">
                Navigation
              </span>
            )}
            <div className="relative flex items-center">
              <button
                type="button"
                {...tooltipBind('toggle_sidebar')}
                onClick={(e) => {
                  setActiveTooltip(null);
                  e.currentTarget.blur();
                  setExpanded((v) => !v);
                }}
                aria-label={expanded ? 'Collapse sidebar ([)' : 'Expand sidebar ([)'}
                aria-expanded={expanded}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8C919F] transition-colors duration-150 hover:bg-white/[0.07] hover:text-white focus-visible:outline-2 focus-visible:outline-accent"
              >
                {expanded ? (
                  <PanelLeftClose className="h-4 w-4" />
                ) : (
                  <PanelLeftOpen className="h-4 w-4" />
                )}
              </button>
              {!expanded && activeTooltip === 'toggle_sidebar' && (
                <span
                  role="tooltip"
                  className="pointer-events-none absolute left-[50px] z-50 flex items-center gap-2 whitespace-nowrap rounded-md border border-white/[0.14] bg-[#181B23] px-2.5 py-1.5 text-[11.5px] font-medium text-white shadow-2xl"
                >
                  <span>Expand sidebar</span>
                  <span className="font-mono text-[10px] text-[#8C919F]">[</span>
                </span>
              )}
            </div>
          </div>

          <nav className="flex flex-col gap-2.5">
            {RAIL_GROUPS.map((group, groupIdx) => (
              <div
                key={group.name}
                className={
                  groupIdx > 0
                    ? expanded
                      ? 'border-t border-white/[0.07] pt-2.5'
                      : 'border-t border-white/[0.07] pt-2'
                    : ''
                }
              >
                {expanded && (
                  <div className="mb-1.5 px-2 text-[10px] font-medium uppercase tracking-[0.11em] text-[#6E7485]">
                    {group.name}
                  </div>
                )}
                <div className="flex flex-col gap-1">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active =
                      activeTab === item.id || (item.id === 'overview' && activeTab === 'research');
                    const numericCue = getNumericCue(item.id);
                    const showResearchSpinner = item.id === 'overview' && researchRunning;

                    return (
                      <div
                        key={item.id}
                        className={`relative flex items-center ${expanded ? 'w-full' : 'justify-center'}`}
                      >
                        {active && (
                          <span
                            className={`absolute h-5 w-[2.5px] rounded-r bg-accent-muted ${
                              expanded ? '-left-2.5' : '-left-2'
                            }`}
                            aria-hidden="true"
                          />
                        )}
                        <button
                          type="button"
                          {...tooltipBind(item.id)}
                          onClick={(e) => {
                            setActiveTooltip(null);
                            e.currentTarget.blur();
                            onSelectTab(item.id);
                          }}
                          aria-label={`${item.label} (Alt+${item.shortcutDigit})`}
                          aria-current={active ? 'page' : undefined}
                          className={`flex items-center rounded-lg transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-accent ${
                            expanded
                              ? 'h-9 w-full justify-between px-2.5 text-left'
                              : 'h-10 w-10 justify-center'
                          } ${
                            active
                              ? 'bg-white/[0.09] text-white'
                              : 'text-[#8C919F] hover:bg-white/[0.06] hover:text-white'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            {showResearchSpinner && !expanded ? (
                              <Loader2 className="h-[18px] w-[18px] shrink-0 animate-spin text-emphasis" />
                            ) : (
                              <Icon
                                className={`h-[18px] w-[18px] shrink-0 ${
                                  active ? 'text-emphasis' : ''
                                }`}
                              />
                            )}
                            {expanded && (
                              <span className="truncate whitespace-nowrap text-[13px] font-medium">
                                {item.label}
                              </span>
                            )}
                          </span>

                          {expanded && (
                            <span className="ml-2 flex shrink-0 items-center gap-1.5 font-mono text-[10.5px] tabular-nums text-[#7C8293]">
                              {showResearchSpinner && (
                                <Loader2
                                  className="h-3 w-3 animate-spin text-emphasis"
                                  aria-label="Research running"
                                />
                              )}
                              {numericCue !== null && (
                                <span className={active ? 'text-emphasis' : 'text-cyan-300/90'}>
                                  {numericCue}
                                </span>
                              )}
                              <span className="text-[#5E6475]">⌥{item.shortcutDigit}</span>
                            </span>
                          )}
                        </button>

                        {!expanded && activeTooltip === item.id && (
                          <span
                            role="tooltip"
                            className="pointer-events-none absolute left-[50px] z-50 flex items-center gap-2 whitespace-nowrap rounded-md border border-white/[0.14] bg-[#181B23] px-2.5 py-1.5 text-[11.5px] font-medium text-white shadow-2xl"
                          >
                            <span>{item.label}</span>
                            {showResearchSpinner && (
                              <span className="font-mono text-[10px] text-emphasis">· Running</span>
                            )}
                            {numericCue !== null && (
                              <span className="font-mono text-[10.5px] tabular-nums text-cyan-300">
                                · {numericCue}
                              </span>
                            )}
                            <span className="font-mono text-[10px] text-[#8C919F]">
                              Alt+{item.shortcutDigit}
                            </span>
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>
        </div>

        {/* Footer account & auth actions */}
        <div
          className={`flex flex-col gap-1 border-t border-white/[0.08] pt-2.5 ${
            expanded ? 'w-full' : 'items-center'
          }`}
        >
          {isSignedIn ? (
            <>
              <div className={`relative flex items-center ${expanded ? 'w-full' : 'justify-center'}`}>
                {activeTab === 'account' && (
                  <span
                    className={`absolute h-5 w-[2.5px] rounded-r bg-accent-muted ${
                      expanded ? '-left-2.5' : '-left-2'
                    }`}
                    aria-hidden="true"
                  />
                )}
                <button
                  type="button"
                  {...tooltipBind('account')}
                  onClick={(e) => {
                    setActiveTooltip(null);
                    e.currentTarget.blur();
                    onSelectTab('account');
                  }}
                  aria-label="Account, Systems & Settings"
                  aria-current={activeTab === 'account' ? 'page' : undefined}
                  className={`flex items-center rounded-lg transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-accent ${
                    expanded
                      ? 'h-9 w-full gap-2.5 px-2.5 text-left'
                      : 'h-10 w-10 justify-center'
                  } ${
                    activeTab === 'account'
                      ? 'bg-white/[0.09] text-white'
                      : 'text-[#8C919F] hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <Settings
                    className={`h-[18px] w-[18px] shrink-0 ${
                      activeTab === 'account' ? 'text-emphasis' : ''
                    }`}
                  />
                  {expanded && (
                    <span className="truncate whitespace-nowrap text-[13px] font-medium">
                      Account &amp; Systems
                    </span>
                  )}
                </button>
                {!expanded && activeTooltip === 'account' && (
                  <span
                    role="tooltip"
                    className="pointer-events-none absolute left-[50px] z-50 whitespace-nowrap rounded-md border border-white/[0.14] bg-[#181B23] px-2.5 py-1.5 text-[11.5px] font-medium text-white shadow-2xl"
                  >
                    Account &amp; Systems
                  </span>
                )}
              </div>

              <div className={`relative flex items-center ${expanded ? 'w-full' : 'justify-center'}`}>
                <button
                  type="button"
                  {...tooltipBind('signout')}
                  onClick={(e) => {
                    setActiveTooltip(null);
                    e.currentTarget.blur();
                    onSignOut();
                  }}
                  aria-label="Sign out"
                  className={`flex items-center rounded-lg text-[#8C919F] transition-colors duration-150 hover:bg-white/[0.06] hover:text-rose-300 focus-visible:outline-2 focus-visible:outline-accent ${
                    expanded
                      ? 'h-9 w-full gap-2.5 px-2.5 text-left'
                      : 'h-10 w-10 justify-center'
                  }`}
                >
                  <LogOut className="h-[17px] w-[17px] shrink-0" />
                  {expanded && (
                    <span className="truncate whitespace-nowrap text-[13px] font-medium">
                      Sign out
                    </span>
                  )}
                </button>
                {!expanded && activeTooltip === 'signout' && (
                  <span
                    role="tooltip"
                    className="pointer-events-none absolute left-[50px] z-50 whitespace-nowrap rounded-md border border-white/[0.14] bg-[#181B23] px-2.5 py-1.5 text-[11.5px] font-medium text-white shadow-2xl"
                  >
                    Sign out
                  </span>
                )}
              </div>
            </>
          ) : (
            <div className={`relative flex items-center ${expanded ? 'w-full' : 'justify-center'}`}>
              <button
                type="button"
                {...tooltipBind('signin')}
                onClick={(e) => {
                  setActiveTooltip(null);
                  e.currentTarget.blur();
                  onOpenAuth();
                }}
                aria-label="Sign in for cloud mesh & wiki sync"
                className={`flex items-center rounded-lg text-cyan-300 transition-colors duration-150 hover:bg-white/[0.06] hover:text-white focus-visible:outline-2 focus-visible:outline-accent ${
                  expanded
                    ? 'h-9 w-full gap-2.5 px-2.5 text-left'
                    : 'h-10 w-10 justify-center'
                }`}
              >
                <LogIn className="h-[17px] w-[17px] shrink-0" />
                {expanded && (
                  <span className="truncate whitespace-nowrap text-[13px] font-medium">
                    Sign in
                  </span>
                )}
              </button>
              {!expanded && activeTooltip === 'signin' && (
                <span
                  role="tooltip"
                  className="pointer-events-none absolute left-[50px] z-50 whitespace-nowrap rounded-md border border-white/[0.14] bg-[#181B23] px-2.5 py-1.5 text-[11.5px] font-medium text-white shadow-2xl"
                >
                  Sign in
                </span>
              )}
            </div>
          )}
        </div>
      </aside>

      {/* Mobile bottom icon rail with >=44px touch targets, safe-area inset & scroll edge cue */}
      <div className="fixed inset-x-0 bottom-0 z-40 md:hidden border-t border-white/[0.09] bg-[#14161B]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]">
        <div className="relative">
          <nav
            aria-label="Mobile workspace navigation"
            className="no-scrollbar flex items-center gap-1 overflow-x-auto snap-x px-2 py-1 pr-7"
          >
            {FLAT_RAIL_ITEMS.map((item) => {
              const Icon = item.icon;
              const active =
                activeTab === item.id || (item.id === 'overview' && activeTab === 'research');
              const showResearchSpinner = item.id === 'overview' && researchRunning;
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    mobileItemRefs.current[item.id] = el;
                  }}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  aria-label={item.label}
                  aria-current={active ? 'page' : undefined}
                  title={item.label}
                  className={`snap-start flex min-h-[44px] min-w-[52px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg px-2 transition-colors ${
                    active ? 'bg-tint text-emphasis' : 'text-[#8E8E98] hover:text-white'
                  }`}
                >
                  {showResearchSpinner ? (
                    <Loader2 className="h-[18px] w-[18px] animate-spin text-emphasis" />
                  ) : (
                    <Icon className="h-[18px] w-[18px]" />
                  )}
                  <span className="whitespace-nowrap text-[10px] font-medium leading-none">
                    {item.shortLabel}
                  </span>
                </button>
              );
            })}
            {isSignedIn ? (
              <button
                ref={(el) => {
                  mobileItemRefs.current.account = el;
                }}
                type="button"
                onClick={() => onSelectTab('account')}
                aria-label="Account & Systems"
                aria-current={activeTab === 'account' ? 'page' : undefined}
                title="Account & Systems"
                className={`snap-start flex min-h-[44px] min-w-[52px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg px-2 transition-colors ${
                  activeTab === 'account'
                    ? 'bg-tint text-emphasis'
                    : 'text-[#8E8E98] hover:text-white'
                }`}
              >
                <Settings className="h-[18px] w-[18px]" />
                <span className="whitespace-nowrap text-[10px] font-medium leading-none">
                  Account
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth}
                aria-label="Sign in"
                title="Sign in"
                className="snap-start flex min-h-[44px] min-w-[52px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg px-2 text-cyan-300 transition-colors hover:text-white"
              >
                <LogIn className="h-[18px] w-[18px]" />
                <span className="whitespace-nowrap text-[10px] font-medium leading-none">
                  Sign in
                </span>
              </button>
            )}
          </nav>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-[#14161B] via-[#14161B]/80 to-transparent"
          />
        </div>
      </div>
    </>
  );
};
