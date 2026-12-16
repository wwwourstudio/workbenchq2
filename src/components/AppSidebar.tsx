import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  X,
} from 'lucide-react';
import { NavTab } from '../types/workbench';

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
      { id: 'overview', label: 'Knowledge', shortLabel: 'Knowledge', shortcutDigit: '2', icon: BookOpen, group: 'Knowledge' },
      { id: 'kernels', label: 'Kernels', shortLabel: 'Kernels', shortcutDigit: '0', icon: Gem, group: 'Knowledge' },
    ],
  },
  {
    name: 'Quantum Compute',
    items: [
      { id: 'qpus', label: 'Hardware', shortLabel: 'Hardware', shortcutDigit: '3', icon: Cpu, group: 'Quantum Compute' },
      { id: 'compiler', label: 'Compiler', shortLabel: 'Compiler', shortcutDigit: '4', icon: Code2, group: 'Quantum Compute' },
      { id: 'mesh', label: 'Mesh', shortLabel: 'Mesh', shortcutDigit: '5', icon: Network, group: 'Quantum Compute' },
      { id: 'viewport', label: 'Lattice', shortLabel: 'Lattice', shortcutDigit: '6', icon: Box, group: 'Quantum Compute' },
    ],
  },
  {
    name: 'Agents & Proof',
    items: [
      { id: 'neural', label: 'Neural', shortLabel: 'Neural', shortcutDigit: '7', icon: BrainCircuit, group: 'Agents & Proof' },
      { id: 'audit', label: 'Proofs', shortLabel: 'Proofs', shortcutDigit: '8', icon: ShieldCheck, group: 'Agents & Proof' },
      { id: 'releases', label: 'Releases', shortLabel: 'Releases', shortcutDigit: '9', icon: History, group: 'Agents & Proof' },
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
  const [dockHidden, setDockHidden] = useState(false);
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
    setDockHidden(false);
  }, [activeTab, expanded]);

  // Lock body scroll and listen for Escape when full-height Workspaces glass drawer is open
  useEffect(() => {
    if (!moreSheetOpen) return;
    setDockHidden(false);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreSheetOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [moreSheetOpen]);

  // Animate mobile dock out on downward scroll and back in on upward scroll across both window and nested scroll panes
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const lastTopByTarget = new WeakMap<EventTarget, number>();
    let rafId = 0;

    const handleScroll = (e: Event) => {
      if (window.innerWidth >= 768 || moreSheetOpen) return;
      const target = e.target;
      if (!target) return;

      let scrollTop = 0;
      let clientHeight = 0;
      let scrollHeight = 0;
      let trackKey: EventTarget = target;

      if (target === document || target === document.documentElement || target === window) {
        trackKey = document;
        scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
        clientHeight = window.innerHeight;
        scrollHeight = document.documentElement.scrollHeight;
      } else if (target instanceof HTMLElement) {
        if (target.closest('[role="dialog"]')) return;
        if (target.scrollHeight <= target.clientHeight + 24) return;
        scrollTop = target.scrollTop;
        clientHeight = target.clientHeight;
        scrollHeight = target.scrollHeight;
      } else {
        return;
      }

      const prevTop = lastTopByTarget.get(trackKey);
      lastTopByTarget.set(trackKey, scrollTop);
      if (prevTop === undefined) return;

      const delta = scrollTop - prevTop;
      if (Math.abs(delta) < 3) return;

      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        if (scrollTop <= 20) {
          setDockHidden(false);
        } else if (scrollTop + clientHeight >= scrollHeight - 28) {
          setDockHidden(false);
        } else if (delta > 8) {
          setDockHidden(true);
        } else if (delta < -6) {
          setDockHidden(false);
        }
      });
    };

    window.addEventListener('scroll', handleScroll, { capture: true, passive: true });
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', handleScroll, { capture: true });
    };
  }, [moreSheetOpen]);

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
                      Account
                    </span>
                  )}
                </button>
                {!expanded && activeTooltip === 'account' && (
                  <span
                    role="tooltip"
                    className="pointer-events-none absolute left-[50px] z-50 whitespace-nowrap rounded-md border border-white/[0.14] bg-[#181B23] px-2.5 py-1.5 text-[11.5px] font-medium text-white shadow-2xl"
                  >
                    Account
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
                  aria-label="Logout"
                  className={`flex items-center rounded-lg text-[#8C919F] transition-colors duration-150 hover:bg-white/[0.06] hover:text-rose-300 focus-visible:outline-2 focus-visible:outline-accent ${
                    expanded
                      ? 'h-9 w-full gap-2.5 px-2.5 text-left'
                      : 'h-10 w-10 justify-center'
                  }`}
                >
                  <LogOut className="h-[17px] w-[17px] shrink-0" />
                  {expanded && (
                    <span className="truncate whitespace-nowrap text-[13px] font-medium">
                      Logout
                    </span>
                  )}
                </button>
                {!expanded && activeTooltip === 'signout' && (
                  <span
                    role="tooltip"
                    className="pointer-events-none absolute left-[50px] z-50 whitespace-nowrap rounded-md border border-white/[0.14] bg-[#181B23] px-2.5 py-1.5 text-[11.5px] font-medium text-white shadow-2xl"
                  >
                    Logout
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
                aria-label="Login"
                className={`flex items-center rounded-lg text-cyan-300 transition-colors duration-150 hover:bg-white/[0.06] hover:text-white focus-visible:outline-2 focus-visible:outline-accent ${
                  expanded
                    ? 'h-9 w-full gap-2.5 px-2.5 text-left'
                    : 'h-10 w-10 justify-center'
                }`}
              >
                <LogIn className="h-[17px] w-[17px] shrink-0" />
                {expanded && (
                  <span className="truncate whitespace-nowrap text-[13px] font-medium">
                    Login
                  </span>
                )}
              </button>
              {!expanded && activeTooltip === 'signin' && (
                <span
                  role="tooltip"
                  className="pointer-events-none absolute left-[50px] z-50 whitespace-nowrap rounded-md border border-white/[0.14] bg-[#181B23] px-2.5 py-1.5 text-[11.5px] font-medium text-white shadow-2xl"
                >
                  Login
                </span>
              )}
            </div>
          )}
        </div>
      </aside>

      {/* Mobile 4-tab scroll-reactive dark glassmorphic floating dock */}
      <div
        className={`fixed inset-x-3 bottom-[max(0.6rem,env(safe-area-inset-bottom))] z-40 md:hidden transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
          dockHidden && !moreSheetOpen
            ? 'translate-y-[calc(100%+28px)] opacity-0 pointer-events-none'
            : 'translate-y-0 opacity-100'
        }`}
      >
        <nav
          aria-label="Mobile workspace navigation"
          className="wb-mobile-dock relative grid h-[56px] grid-cols-4 items-center gap-1 overflow-hidden rounded-[22px] p-1"
        >
          {(
            [
              {
                id: 'chat' as const,
                label: 'Chat',
                icon: MessageSquare,
                isActive: activeTab === 'chat' && !moreSheetOpen,
                onClick: () => {
                  setMoreSheetOpen(false);
                  onSelectTab('chat');
                },
              },
              {
                id: 'overview' as const,
                label: 'Studio',
                icon: BookOpen,
                isActive: (activeTab === 'overview' || activeTab === 'research') && !moreSheetOpen,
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
                cue: typeof syncedQpuCount === 'number' && syncedQpuCount > 0 ? syncedQpuCount : null,
                isActive:
                  !moreSheetOpen &&
                  (activeTab === 'qpus' ||
                    activeTab === 'compiler' ||
                    activeTab === 'mesh' ||
                    activeTab === 'viewport'),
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
              cue?: number | null;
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
                className={`relative flex h-full min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-[18px] px-1 transition-[transform,color,background-color] duration-200 active:scale-[0.95] ${
                  tab.isActive
                    ? 'wb-mobile-dock-tab--active text-white'
                    : 'text-[#9399AB] hover:text-white'
                }`}
              >
                {tab.isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 h-[2.5px] w-7 rounded-b-full bg-gradient-to-r from-[#ff4d00] via-[#ff9d6e] to-[#ff4d00] shadow-[0_0_12px_rgba(255,77,0,0.9)]"
                  />
                )}
                {tab.spinning ? (
                  <Loader2 className="h-[19px] w-[19px] animate-spin text-[#ff6e30]" />
                ) : (
                  <Icon
                    className={`h-[19px] w-[19px] transition-transform duration-200 ${
                      tab.isActive ? 'scale-105 text-[#ff6e30]' : ''
                    }`}
                  />
                )}
                <span
                  className={`flex items-center gap-1 whitespace-nowrap text-[10.5px] leading-none tracking-tight ${
                    tab.isActive ? 'font-semibold text-white' : 'font-medium'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.cue ? (
                    <span className="font-mono text-[9.5px] tabular-nums text-[#ff8652]">
                      {tab.cue}
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Full-height Glassmorphic Workspaces Overlay — compact, above-the-fold, zero clipping */}
      {moreSheetOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="wb-workspaces-backdrop fixed inset-0 z-[80] md:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Workspaces"
          >
            <div className="wb-workspaces-glass flex h-dvh w-full flex-col justify-between text-[#F4F5F7] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
              {/* Atmospheric ambient orange radial blurs */}
              <div className="wb-workspaces-blur-a" aria-hidden="true" />
              <div className="wb-workspaces-blur-b" aria-hidden="true" />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#ff4d00]/65 to-transparent"
              />

              {/* Compact Header */}
              <header className="relative z-10 flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#ff4d00]/45 bg-gradient-to-br from-[#ff4d00]/25 to-[#ff4d00]/5 text-[#ff6e30] shadow-[0_0_20px_-6px_rgba(255,77,0,0.65)]">
                    <LayoutGrid className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="truncate font-display text-[16px] font-semibold tracking-tight text-white">
                      Workspaces
                    </h2>
                    <p className="truncate font-mono text-[10.5px] text-[#9EA4B4]">
                      11 modules · instant switch
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMoreSheetOpen(false)}
                  aria-label="Close Workspaces"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/[0.12] bg-white/[0.06] text-[#D4D6DF] transition-colors hover:border-[#ff4d00]/50 hover:text-white active:scale-[0.96]"
                >
                  <X className="h-5 w-5" />
                </button>
              </header>

              {/* Organized Above-the-Fold Module Matrix */}
              <div className="relative z-10 flex min-h-0 flex-1 flex-col justify-evenly gap-2 overflow-y-auto overscroll-contain px-3.5 py-2.5">
                {RAIL_GROUPS.map((group) => {
                  const isThreeCol = group.items.length === 3;
                  return (
                    <section key={group.name} aria-label={group.name} className="space-y-1.5">
                      <div className="flex items-center justify-between px-0.5">
                        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#949AA9]">
                          {group.name}
                        </span>
                      </div>
                      <div className={`grid gap-2 ${isThreeCol ? 'grid-cols-3' : 'grid-cols-2'}`}>
                        {group.items.map((item) => {
                          const Icon = item.icon;
                          const active =
                            activeTab === item.id ||
                            (item.id === 'overview' && activeTab === 'research');
                          const countText =
                            item.id === 'overview' &&
                            typeof wikiPaperCount === 'number' &&
                            wikiPaperCount > 0
                              ? `${wikiPaperCount}`
                              : item.id === 'qpus' &&
                                  typeof syncedQpuCount === 'number' &&
                                  syncedQpuCount > 0
                                ? `${syncedQpuCount} live`
                                : item.id === 'releases' &&
                                    typeof releaseCount === 'number' &&
                                    releaseCount > 0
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
                              aria-current={active ? 'page' : undefined}
                              className={`wb-workspaces-tile ${
                                active ? 'wb-workspaces-tile--active text-white' : 'text-[#D8DBE5] hover:text-white'
                              } ${
                                isThreeCol
                                  ? 'flex min-h-[60px] flex-col items-center justify-center gap-1 rounded-2xl px-2 py-2 text-center'
                                  : 'flex min-h-[46px] items-center gap-2.5 rounded-2xl px-3 py-1.5 text-left'
                              }`}
                            >
                              <Icon
                                className={`h-[18px] w-[18px] shrink-0 ${
                                  active ? 'text-[#ff6e30]' : 'text-[#9DA4B6]'
                                }`}
                              />
                              <div className="min-w-0">
                                <div
                                  className={`truncate leading-tight ${
                                    isThreeCol
                                      ? 'text-[11.5px] font-semibold'
                                      : 'text-[12.5px] font-semibold'
                                  }`}
                                >
                                  {item.shortLabel}
                                </div>
                                {countText && (
                                  <div
                                    className={`mt-0.5 truncate font-mono text-[10px] tabular-nums ${
                                      active ? 'text-[#ffb490]' : 'text-[#ff7b42]'
                                    }`}
                                  >
                                    {countText}
                                  </div>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  );
                })}

                {/* Compact Hardware & System Strip */}
                <section
                  aria-label="Hardware and system controls"
                  className="space-y-1.5 border-t border-white/[0.08] pt-2"
                >
                  <div className="px-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#949AA9]">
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
                        className="wb-workspaces-tile flex min-h-[44px] items-center gap-2 rounded-xl px-3 text-[12px] font-medium text-[#E0E3EC]"
                      >
                        <Network className="h-4 w-4 shrink-0 text-[#ff6e30]" />
                        <span className="truncate">Mesh</span>
                      </button>
                    )}
                    {onOpenQpuConnect && (
                      <button
                        type="button"
                        onClick={() => {
                          setMoreSheetOpen(false);
                          onOpenQpuConnect();
                        }}
                        className="wb-workspaces-tile flex min-h-[44px] items-center gap-2 rounded-xl px-3 text-[12px] font-medium text-[#E0E3EC]"
                      >
                        <Plug className="h-4 w-4 shrink-0 text-[#ff6e30]" />
                        <span className="truncate">Connect</span>
                      </button>
                    )}
                    {onOpenCommandPalette && (
                      <button
                        type="button"
                        onClick={() => {
                          setMoreSheetOpen(false);
                          onOpenCommandPalette();
                        }}
                        className="wb-workspaces-tile flex min-h-[44px] items-center gap-2 rounded-xl px-3 text-[12px] font-medium text-[#E0E3EC]"
                      >
                        <Command className="h-4 w-4 shrink-0 text-[#9DA4B6]" />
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
                        className="wb-workspaces-tile flex min-h-[44px] items-center gap-2 rounded-xl px-3 text-[12px] font-medium text-[#E0E3EC]"
                      >
                        <Cpu className="h-4 w-4 shrink-0 text-emerald-400" />
                        <span className="truncate">Status</span>
                      </button>
                    )}
                  </div>
                </section>
              </div>

              {/* Pinned Account / Auth Footer */}
              <footer className="relative z-10 shrink-0 border-t border-white/[0.08] bg-black/30 px-3.5 py-2.5 backdrop-blur-md">
                {isSignedIn ? (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setMoreSheetOpen(false);
                        onSelectTab('account');
                      }}
                      className={`wb-workspaces-tile flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-3 text-[12.5px] font-semibold ${
                        activeTab === 'account'
                          ? 'wb-workspaces-tile--active text-white'
                          : 'text-[#E4E6EE]'
                      }`}
                    >
                      <Settings className="h-4 w-4 shrink-0 text-[#ff6e30]" />
                      <span className="truncate">Account</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMoreSheetOpen(false);
                        onSignOut();
                      }}
                      className="wb-workspaces-tile flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-3 text-[12.5px] font-semibold text-rose-300"
                    >
                      <LogOut className="h-4 w-4 shrink-0" />
                      <span className="truncate">Logout</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setMoreSheetOpen(false);
                      onOpenAuth();
                    }}
                    className="wb-orange-cta flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl px-4 text-[13px] font-semibold text-white transition-transform active:scale-[0.98]"
                  >
                    <LogIn className="h-4 w-4" />
                    <span>Login</span>
                  </button>
                )}
              </footer>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};
