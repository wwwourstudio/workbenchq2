import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Box,
  BrainCircuit,
  Code2,
  Command,
  Cpu,
  Gem,
  History,
  LayoutGrid,
  Loader2,
  LogIn,
  LogOut,
  MessageSquare,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import { NavTab } from '../types/workbench';
import { MobileBottomSheet } from './mobile/MobilePrimitives';

interface AppSidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  isSignedIn: boolean;
  onSignOut: () => void;
  onOpenAuth: () => void;
  onOpenQpuConnect?: () => void;
  onOpenMeshSync?: () => void;
  onOpenCommandPalette?: () => void;
  onOpenJepaInspector?: () => void;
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
      { id: 'audit', label: 'Proof, Sweeps & Stress', shortLabel: 'Proof', shortcutDigit: '8', icon: ShieldCheck, group: 'Agents & Proof' },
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
  onOpenQpuConnect,
  onOpenMeshSync,
  onOpenCommandPalette,
  onOpenJepaInspector,
  wikiPaperCount,
  syncedQpuCount,
  releaseCount,
  researchRunning = false,
}) => {
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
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

      {/* Mobile 4-tab fixed thumb bar + slide-up "All Workspaces" sheet */}
      <div className="fixed inset-x-0 bottom-0 z-40 md:hidden border-t border-white/[0.09] bg-[#12141A]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]">
        <nav
          aria-label="Mobile workspace navigation"
          className="grid h-14 grid-cols-4 items-center px-1.5"
        >
          {(
            [
              {
                id: 'chat' as const,
                label: 'Chat',
                icon: MessageSquare,
                isActive: activeTab === 'chat',
                onClick: () => {
                  setMoreSheetOpen(false);
                  onSelectTab('chat');
                },
              },
              {
                id: 'overview' as const,
                label: 'Studio',
                icon: BookOpen,
                isActive: activeTab === 'overview' || activeTab === 'research',
                spinning: researchRunning,
                onClick: () => {
                  setMoreSheetOpen(false);
                  onSelectTab('overview');
                },
              },
              {
                id: 'qpus' as const,
                label: 'Compute',
                icon: Cpu,
                isActive:
                  activeTab === 'qpus' ||
                  activeTab === 'compiler' ||
                  activeTab === 'mesh' ||
                  activeTab === 'viewport',
                onClick: () => {
                  setMoreSheetOpen(false);
                  if (
                    activeTab === 'qpus' ||
                    activeTab === 'compiler' ||
                    activeTab === 'mesh' ||
                    activeTab === 'viewport'
                  ) {
                    setMoreSheetOpen(true);
                  } else {
                    onSelectTab('qpus');
                  }
                },
              },
              {
                id: 'more' as const,
                label: 'More',
                icon: LayoutGrid,
                isActive:
                  moreSheetOpen ||
                  activeTab === 'kernels' ||
                  activeTab === 'neural' ||
                  activeTab === 'audit' ||
                  activeTab === 'releases' ||
                  activeTab === 'account',
                onClick: () => setMoreSheetOpen((prev) => !prev),
              },
            ] as Array<{
              id: string;
              label: string;
              icon: React.ComponentType<{ className?: string }>;
              isActive: boolean;
              spinning?: boolean;
              onClick: () => void;
            }>
          ).map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={tab.onClick}
                aria-label={tab.label}
                aria-current={tab.isActive && tab.id !== 'more' ? 'page' : undefined}
                aria-expanded={tab.id === 'more' ? moreSheetOpen : undefined}
                className={`relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 transition-colors active:scale-[0.97] ${
                  tab.isActive ? 'text-[#ff6e30]' : 'text-[#8E94A4] hover:text-white'
                }`}
              >
                {tab.isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0.5 h-0.5 w-6 rounded-full bg-[#ff4d00]"
                  />
                )}
                {tab.spinning ? (
                  <Loader2 className="h-[19px] w-[19px] animate-spin text-[#ff6e30]" />
                ) : (
                  <Icon className="h-[19px] w-[19px]" />
                )}
                <span className="whitespace-nowrap text-[10px] font-medium leading-none tracking-tight">
                  {tab.label}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Slide-up "All Workspaces" sheet giving 1-tap access to all 11 pages & global tools */}
      <MobileBottomSheet
        open={moreSheetOpen}
        onClose={() => setMoreSheetOpen(false)}
        title="Workspaces"
        subtitle="All 11 quantum, research & proof modules"
      >
        <div className="space-y-4 pb-1">
          {RAIL_GROUPS.map((group) => (
            <div key={group.name} className="space-y-2">
              <div className="px-0.5 text-[11px] font-semibold tracking-wide text-[#8E94A4]">
                {group.name}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active =
                    activeTab === item.id ||
                    (item.id === 'overview' && activeTab === 'research');
                  const countText =
                    item.id === 'overview' && typeof wikiPaperCount === 'number' && wikiPaperCount > 0
                      ? `${wikiPaperCount}`
                      : item.id === 'qpus' && typeof syncedQpuCount === 'number' && syncedQpuCount > 0
                      ? `${syncedQpuCount} live`
                      : item.id === 'releases' && typeof releaseCount === 'number' && releaseCount > 0
                      ? `${releaseCount}`
                      : null;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setMoreSheetOpen(false);
                        onSelectTab(item.id);
                      }}
                      className={`flex min-h-[48px] items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors active:scale-[0.98] ${
                        active
                          ? 'border-[#ff4d00]/50 bg-[#ff4d00]/12 text-white'
                          : 'border-white/[0.08] bg-[#181B24] text-[#D4D6DF] hover:border-white/20 hover:text-white'
                      }`}
                    >
                      <Icon
                        className={`h-[18px] w-[18px] shrink-0 ${
                          active ? 'text-[#ff6e30]' : 'text-[#8E94A4]'
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[12.5px] font-medium leading-tight">
                          {item.shortLabel}
                        </div>
                        {countText && (
                          <div className="mt-0.5 truncate font-mono text-[10px] tabular-nums text-[#8E94A4]">
                            {countText}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {/* Quick Actions & Account */}
          <div className="space-y-2 border-t border-white/[0.08] pt-3">
            <div className="px-0.5 text-[11px] font-semibold tracking-wide text-[#8E94A4]">
              Hardware &amp; System
            </div>
            <div className="grid grid-cols-2 gap-2">
              {onOpenMeshSync && (
                <button
                  type="button"
                  onClick={() => {
                    setMoreSheetOpen(false);
                    onOpenMeshSync();
                  }}
                  className="flex min-h-[44px] items-center gap-2 rounded-xl border border-white/[0.08] bg-[#181B24] px-3 text-[12px] font-medium text-[#D4D6DF] active:scale-[0.98]"
                >
                  <Network className="h-4 w-4 shrink-0 text-[#ff6e30]" />
                  <span className="truncate">Online Mesh</span>
                </button>
              )}
              {onOpenQpuConnect && (
                <button
                  type="button"
                  onClick={() => {
                    setMoreSheetOpen(false);
                    onOpenQpuConnect();
                  }}
                  className="flex min-h-[44px] items-center gap-2 rounded-xl border border-white/[0.08] bg-[#181B24] px-3 text-[12px] font-medium text-[#D4D6DF] active:scale-[0.98]"
                >
                  <Plug className="h-4 w-4 shrink-0 text-[#ff6e30]" />
                  <span className="truncate">Link QPU</span>
                </button>
              )}
              {onOpenCommandPalette && (
                <button
                  type="button"
                  onClick={() => {
                    setMoreSheetOpen(false);
                    onOpenCommandPalette();
                  }}
                  className="flex min-h-[44px] items-center gap-2 rounded-xl border border-white/[0.08] bg-[#181B24] px-3 text-[12px] font-medium text-[#D4D6DF] active:scale-[0.98]"
                >
                  <Command className="h-4 w-4 shrink-0 text-[#8E94A4]" />
                  <span className="truncate">Commands</span>
                </button>
              )}
              {onOpenJepaInspector && (
                <button
                  type="button"
                  onClick={() => {
                    setMoreSheetOpen(false);
                    onOpenJepaInspector();
                  }}
                  className="flex min-h-[44px] items-center gap-2 rounded-xl border border-white/[0.08] bg-[#181B24] px-3 text-[12px] font-medium text-[#D4D6DF] active:scale-[0.98]"
                >
                  <Cpu className="h-4 w-4 shrink-0 text-emerald-400" />
                  <span className="truncate">JEPA Status</span>
                </button>
              )}
              {isSignedIn ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setMoreSheetOpen(false);
                      onSelectTab('account');
                    }}
                    className={`flex min-h-[44px] items-center gap-2 rounded-xl border px-3 text-[12px] font-medium active:scale-[0.98] ${
                      activeTab === 'account'
                        ? 'border-[#ff4d00]/50 bg-[#ff4d00]/12 text-white'
                        : 'border-white/[0.08] bg-[#181B24] text-[#D4D6DF]'
                    }`}
                  >
                    <Settings className="h-4 w-4 shrink-0 text-[#8E94A4]" />
                    <span className="truncate">Account</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMoreSheetOpen(false);
                      onSignOut();
                    }}
                    className="flex min-h-[44px] items-center gap-2 rounded-xl border border-white/[0.08] bg-[#181B24] px-3 text-[12px] font-medium text-rose-300 active:scale-[0.98]"
                  >
                    <LogOut className="h-4 w-4 shrink-0" />
                    <span className="truncate">Sign out</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMoreSheetOpen(false);
                    onOpenAuth();
                  }}
                  className="col-span-2 flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#ff4d00] px-3 text-[13px] font-semibold text-white active:scale-[0.98]"
                >
                  <LogIn className="h-4 w-4" />
                  <span>Sign in for Cloud Sync</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </MobileBottomSheet>
    </>
  );
};
