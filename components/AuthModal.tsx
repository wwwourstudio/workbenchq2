import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ExternalLink,
  Eye,
  EyeOff,
  Fingerprint,
  Loader2,
  Lock,
  Mail,
  ScanFace,
  User as UserIcon,
  X,
} from "lucide-react";
import { WorkBenchWordmark } from "./WorkBenchLogo";
import type { PresenceTranscriptEntry } from "./PresenceCheck";
import {
  commitPresence,
  hasPasskeyOnDevice,
  completeRegistration,
  completeSignIn,
  describePasskeyError,
  detectPasskeySupport,
  prepareRegistration,
  prepareSignIn,
  type PasskeyErrorInfo,
  type PasskeySupport,
  type PreparedRegistration,
  type PreparedSignIn,
} from "../lib/passkeyClient";

import { lazyWithReload } from "../lib/chunkReload.ts";
const PresenceCheck = lazyWithReload(() =>
  import("./PresenceCheck").then((m) => ({ default: m.PresenceCheck })),
);

type Tab = "signin" | "signup";
type Method = "passkey" | "google" | "email";
type Prepared = PreparedSignIn | PreparedRegistration;

interface AuthModalProps {
  open: boolean;
  mode: Tab;
  onClose: () => void;
  onGoogleAuth: () => Promise<void>;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onEmailSignUp: (name: string, email: string, password: string) => Promise<void>;
  onResetPassword: (email: string) => Promise<void>;
  /** Called after a passkey sign-in or sign-up succeeds (Firebase auth state updates on its own). */
  onPasskeyComplete?: (kind: "signin" | "signup") => void;
  reasonText?: string | null;
}

function formatAuthError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  const map: [string, string][] = [
    ["auth/invalid-credential", "That email and password don’t match. Check them or reset your password."],
    ["auth/wrong-password", "That email and password don’t match. Check them or reset your password."],
    ["auth/user-not-found", "No account uses that email. Create an account instead."],
    ["auth/email-already-in-use", "An account already uses that email. Sign in or reset your password."],
    ["auth/weak-password", "Use a password of at least 6 characters."],
    ["auth/invalid-email", "Enter a valid email address."],
    ["auth/operation-not-allowed", "Email sign-in is turned off for this app. Use Google instead."],
    ["auth/popup-blocked", "Your browser blocked the Google window. Allow pop-ups for this site and try again."],
    ["auth/cancelled-popup-request", "A Google sign-in window is already open. Finish or close it first."],
    ["auth/account-exists-with-different-credential", "That email already has an account with a different sign-in method. Use email and password."],
    ["auth/popup-closed-by-user", "The Google window was closed before sign-in finished."],
    ["auth/too-many-requests", "Too many attempts. Wait a minute, then try again."],
  ];
  for (const [code, text] of map) if (raw.includes(code)) return text;
  if (raw.includes("auth/unauthorized-domain")) {
    return `Google sign-in isn’t enabled for ${window.location.hostname} yet. Add it under Firebase Authentication → Settings → Authorized domains.`;
  }
  return error instanceof Error ? error.message : "Sign-in didn’t complete. Try again.";
}

const inputClass =
  "w-full rounded-xl border border-white/[0.09] bg-white/[0.03] py-2.5 pl-10 pr-3 text-sm text-white placeholder-zinc-600 transition-colors focus:border-accent/70 focus:bg-white/[0.05] focus:outline-none";

const Field: React.FC<{
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  aside?: React.ReactNode;
  children: React.ReactNode;
}> = ({ id, label, icon: Icon, aside, children }) => (
  <div>
    <div className="flex items-center justify-between">
      <label htmlFor={id} className="text-[12px] font-medium text-zinc-400">
        {label}
      </label>
      {aside}
    </div>
    <div className="relative mt-1.5">
      <Icon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-600" />
      {children}
    </div>
  </div>
);

const GoogleMark = () => (
  <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
    <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
  </svg>
);

/** The two real steps of passkey sign-in, so people know where they are. */
const Stepper: React.FC<{ faceState: "active" | "done" | "skipped"; confirmActive: boolean }> = ({
  faceState,
  confirmActive,
}) => {
  const item = (n: number, label: string, state: "active" | "done" | "skipped" | "waiting") => (
    <li className="flex items-center gap-2" aria-current={state === "active" ? "step" : undefined}>
      <span
        aria-hidden
        className={`flex h-5 w-5 items-center justify-center rounded-full text-[10.5px] font-semibold transition-colors duration-300 ${
          state === "done"
            ? "bg-emerald-400 text-black"
            : state === "active"
              ? "bg-control text-white"
              : "bg-white/[0.08] text-zinc-500"
        }`}
      >
        {state === "done" ? <Check className="h-3 w-3" strokeWidth={3} aria-hidden /> : n}
      </span>
      <span
        className={`text-[12.5px] ${
          state === "active" ? "text-white" : state === "done" ? "text-zinc-300" : "text-zinc-500"
        } ${state === "skipped" ? "line-through decoration-zinc-600" : ""}`}
      >
        {label}
        <span className="sr-only">
          {state === "done" ? " (done)" : state === "skipped" ? " (skipped)" : state === "active" ? " (current step)" : ""}
        </span>
      </span>
    </li>
  );
  return (
    <ol className="flex list-none items-center gap-3 p-0" aria-label="Sign-in steps">
      {item(1, "Presence check", faceState)}
      <li className="h-px w-6 bg-white/10" aria-hidden role="presentation" />
      {item(2, "Confirm on this device", confirmActive ? "active" : "waiting")}
    </ol>
  );
};

/** Horizontal sign-in method switcher: one method on screen at a time, no scrolling to find the others. */
const MethodTabs: React.FC<{
  method: Method;
  onChange: (m: Method) => void;
  passkeyAvailable: boolean;
  deviceLabel: string;
}> = ({ method, onChange, passkeyAvailable, deviceLabel }) => {
  const tabs: Array<{ id: Method; label: string; icon: React.ReactNode; dim?: boolean }> = [
    { id: "passkey", label: deviceLabel, icon: <Fingerprint className="h-4 w-4" aria-hidden />, dim: !passkeyAvailable },
    { id: "google", label: "Google", icon: <GoogleMark /> },
    { id: "email", label: "Email", icon: <Mail className="h-4 w-4" aria-hidden /> },
  ];
  const index = tabs.findIndex((t) => t.id === method);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const next = tabs[(index + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length].id;
    onChange(next);
    document.getElementById(`wb-auth-tab-${next}`)?.focus();
  };
  return (
    <div
      role="tablist"
      aria-label="How do you want to sign in?"
      onKeyDown={onKeyDown}
      className="relative mt-4 grid grid-cols-3 rounded-xl border border-white/[0.07] bg-white/[0.03] p-1"
    >
      <span
        aria-hidden
        className="absolute inset-y-1 left-1 rounded-lg border border-white/[0.08] bg-[#1A1B22] shadow-[0_4px_14px_-6px_rgba(0,0,0,0.8)] transition-transform duration-300 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none"
        style={{ width: "calc((100% - 0.5rem) / 3)", transform: `translateX(${index * 100}%)` }}
      />
      {tabs.map((t) => {
        const active = t.id === method;
        return (
          <button
            key={t.id}
            id={`wb-auth-tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={active}
            aria-controls={`wb-auth-panel-${t.id}`}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(t.id)}
            className={`relative z-10 flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2 text-[12.5px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
              active ? "text-white" : t.dim ? "text-zinc-600 hover:text-zinc-400" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <span className={active && t.id === "passkey" ? "text-emphasis" : ""}>{t.icon}</span>
            <span className="truncate">{t.label}</span>
          </button>
        );
      })}
    </div>
  );
};

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  mode,
  onClose,
  onGoogleAuth,
  onEmailSignIn,
  onEmailSignUp,
  onResetPassword,
  onPasskeyComplete,
  reasonText,
}) => {
  const [tab, setTab] = useState<Tab>(mode);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [emailLoading, setEmailLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [err, setErr] = useState<PasskeyErrorInfo | null>(null);
  const [method, setMethod] = useState<Method>("passkey");

  const [support, setSupport] = useState<PasskeySupport | null>(null);
  const [useCamera, setUseCamera] = useState(true);
  const [cameraRun, setCameraRun] = useState(0); // remounts the camera check on retry / tab switch
  const [transcript, setTranscript] = useState<PresenceTranscriptEntry[] | null>(null);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [prepareFailed, setPrepareFailed] = useState<string | null>(null);
  const [commitment, setCommitment] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const prepareSeq = useRef(0);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const passkeyReady = Boolean(support?.webauthn && support.serverReady && !support.embedded);

  // Reset whenever the window opens.
  useEffect(() => {
    if (!open) return;
    // Signing in on a device that has never had a passkey just opens the browser's
    // "No passkeys available" dialog, so start new devices on account creation.
    setTab(mode === "signin" && !hasPasskeyOnDevice() ? "signup" : mode);
    setErr(null);
    setNotice(null);
    setMethod("passkey");
    setUseCamera(true);
    setTranscript(null);
    setCameraRun((n) => n + 1);
    let alive = true;
    setSupport(null);
    void detectPasskeySupport().then((s) => {
      if (!alive) return;
      setSupport(s);
      if (!(s.webauthn && s.serverReady && !s.embedded)) setMethod("google");
    });
    return () => {
      alive = false;
    };
  }, [open, mode]);

  /** Fetch a fresh server challenge so the passkey prompt can open straight from the tap. */
  const prepare = useCallback(() => {
    const seq = ++prepareSeq.current;
    setPrepared(null);
    setPrepareFailed(null);
    const p: Promise<Prepared> = tab === "signup" ? prepareRegistration(name.trim() || null) : prepareSignIn();
    p.then(
      (value) => {
        if (seq === prepareSeq.current) setPrepared(value);
      },
      (error: unknown) => {
        if (seq === prepareSeq.current) setPrepareFailed(error instanceof Error ? error.message : "Couldn’t reach the server.");
      },
    );
  }, [tab, name]);

  // Challenges expire after 5 minutes: fetch on open, on tab/name change, and refresh every 4 minutes.
  useEffect(() => {
    if (!open || !passkeyReady) return;
    const t = window.setTimeout(prepare, tab === "signup" ? 350 : 0);
    const refresh = window.setInterval(prepare, 4 * 60 * 1000);
    return () => {
      window.clearTimeout(t);
      window.clearInterval(refresh);
    };
  }, [open, passkeyReady, prepare, tab]);

  // The camera transcript is bound to the current challenge (hashing is async, so do it before the tap).
  useEffect(() => {
    let alive = true;
    setCommitment(null);
    if (transcript && prepared) {
      void commitPresence(prepared.options.challenge, transcript).then((c) => {
        if (alive) setCommitment(c);
      });
    }
    return () => {
      alive = false;
    };
  }, [transcript, prepared]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;

  const faceDone = transcript !== null;
  const faceGateOpen = !useCamera || faceDone;
  const canConfirm = faceGateOpen && prepared !== null && (!faceDone || commitment !== null) && !working;
  const busy = working || emailLoading || googleLoading;

  /** keepFace: carry a finished face check over (it is re-bound to the new challenge). */
  const switchTab = (next: Tab, keepFace = false) => {
    if (next === tab) return;
    setTab(next);
    setErr(null);
    setNotice(null);
    if (keepFace && faceDone) return;
    setTranscript(null);
    setCameraRun((n) => n + 1);
  };

  const runPasskey = async () => {
    if (!prepared) return;
    const used = prepared;
    setWorking(true);
    setErr(null);
    try {
      // No await before this call: it must run inside the tap's user gesture.
      if (used.kind === "signin") await completeSignIn(used, faceDone ? commitment : null);
      else await completeRegistration(used, faceDone ? commitment : null);
      onPasskeyComplete?.(used.kind === "signin" ? "signin" : "signup");
      onCloseRef.current();
    } catch (error) {
      setErr(describePasskeyError(error, used.kind === "signin" ? "signin" : "register"));
      prepare(); // each challenge is single-use
    } finally {
      setWorking(false);
    }
  };

  const handleGoogle = async () => {
    setGoogleLoading(true);
    setErr(null);
    setNotice(null);
    try {
      await onGoogleAuth();
      onClose();
    } catch (error) {
      setErr({ message: formatAuthError(error), suggestCreate: false });
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setNotice(null);
    const cleanEmail = email.trim();
    const fail = (message: string) => setErr({ message, suggestCreate: false });
    if (!cleanEmail.includes("@")) return fail("Enter a valid email address.");
    if (password.length < 6) return fail("Use a password of at least 6 characters.");
    if (tab === "signup") {
      if (!name.trim()) return fail("Enter your name.");
      if (password !== confirmPassword) return fail("The two passwords don’t match.");
    }
    setEmailLoading(true);
    try {
      if (tab === "signup") await onEmailSignUp(name.trim(), cleanEmail, password);
      else await onEmailSignIn(cleanEmail, password);
      onClose();
    } catch (error) {
      fail(formatAuthError(error));
    } finally {
      setEmailLoading(false);
    }
  };

  const handleReset = async () => {
    setErr(null);
    setNotice(null);
    const cleanEmail = email.trim();
    if (!cleanEmail.includes("@")) {
      setErr({ message: "Enter your email above, then choose Forgot password.", suggestCreate: false });
      return;
    }
    setEmailLoading(true);
    try {
      await onResetPassword(cleanEmail);
      setNotice(`We sent a reset link to ${cleanEmail}.`);
    } catch (error) {
      setErr({ message: formatAuthError(error), suggestCreate: false });
    } finally {
      setEmailLoading(false);
    }
  };

  const deviceWord = support?.platformAuthenticator ? "Face ID or fingerprint" : "your phone or a security key";
  const confirmLabel = working
    ? "Waiting for your device…"
    : !faceGateOpen
      ? "Finish the presence check first"
      : prepareFailed
        ? "Try again"
        : !prepared || (faceDone && !commitment)
          ? "Getting ready…"
          : tab === "signup"
            ? `Sign up with ${deviceWord}`
            : `Sign in with ${deviceWord}`;

  const unavailableReason = !support
    ? null
    : support.embedded
      ? "embedded"
      : !support.webauthn
        ? "browser"
        : !support.serverReady
          ? "server"
          : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-md sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="relative max-h-[96dvh] w-full max-w-[420px] overflow-y-auto rounded-t-3xl border border-white/[0.09] bg-[#0B0B0F] px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-4 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)] motion-safe:animate-[wb-sheet-in_260ms_cubic-bezier(.2,.8,.2,1)] sm:rounded-3xl sm:px-7 sm:pb-6 sm:pt-5"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={tab === "signup" ? "Create your WorkBenchQ account" : "Sign in to WorkBenchQ"}
      >
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-40 rounded-t-3xl bg-[radial-gradient(60%_100%_at_50%_0%,rgba(255, 77, 0,0.10),transparent)]"
          aria-hidden
        />

        <header className="relative flex items-center justify-between">
          <WorkBenchWordmark size={22} textSizeClass="text-[16px]" />
          <button
            type="button"
            onClick={onClose}
            className="-mr-2 flex h-10 w-10 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="relative mt-4">
          <h2 className="font-display text-[24px] font-semibold leading-tight tracking-tight text-white">
            {tab === "signup" ? "Create your account" : "Welcome back"}
          </h2>
          <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-400">
            {reasonText ??
              (tab === "signup" ? "No password to remember." : "Sign in to pick up where you left off.")}{" "}
            <button
              type="button"
              disabled={busy}
              onClick={() => switchTab(tab === "signup" ? "signin" : "signup")}
              className="font-medium text-emphasis underline-offset-2 hover:underline disabled:opacity-50"
            >
              {tab === "signup" ? "I already have an account" : "Create an account"}
            </button>
          </p>
        </div>

        {err && (
          <div
            role="alert"
            className="relative mt-5 flex gap-2.5 rounded-xl border border-rose-500/25 bg-rose-500/[0.07] px-3.5 py-3 text-[12.5px] leading-relaxed text-rose-100"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden />
            <div>
              <p>{err.message}</p>
              {err.suggestCreate && tab === "signin" && (
                <button
                  type="button"
                  onClick={() => switchTab("signup", true)}
                  className="mt-1.5 font-semibold text-white underline underline-offset-2"
                >
                  Create a new passkey on this device
                </button>
              )}
            </div>
          </div>
        )}
        {notice && (
          <div className="relative mt-5 flex gap-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.07] px-3.5 py-3 text-[12.5px] text-emerald-100">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden />
            {notice}
          </div>
        )}

        {!support && (
          <div className="mt-8 flex justify-center text-zinc-500">
            <Loader2 className="h-5 w-5 motion-safe:animate-spin" aria-label="Loading sign-in options" />
          </div>
        )}

        {support && (
          <MethodTabs
            method={method}
            onChange={(m) => {
              setMethod(m);
              setErr(null);
            }}
            passkeyAvailable={passkeyReady}
            deviceLabel="Passkey"
          />
        )}

        {passkeyReady && method === "passkey" && (
          <section
            id="wb-auth-panel-passkey"
            role="tabpanel"
            aria-labelledby="wb-auth-tab-passkey"
            className="relative mt-5 motion-safe:animate-[wb-panel-in_220ms_cubic-bezier(.2,.8,.2,1)]"
          >
            <Stepper
              faceState={!useCamera ? "skipped" : faceDone ? "done" : "active"}
              confirmActive={faceGateOpen}
            />

            {tab === "signup" && (
              <div className="mt-4">
                <Field id="wb-auth-pk-name" label="Your name (optional)" icon={UserIcon}>
                  <input
                    id="wb-auth-pk-name"
                    type="text"
                    autoComplete="name"
                    maxLength={60}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ada Lovelace"
                    className={inputClass}
                  />
                </Field>
                <p className="mt-2 text-[11.5px] leading-relaxed text-zinc-500">
                  This makes a new WorkBenchQ account. Already signed up with Google or email? Sign in that way,
                  then add a passkey in Account settings so both work.
                </p>
              </div>
            )}

            <div className="mt-4">
              {useCamera ? (
                <Suspense fallback={null}>
                  <PresenceCheck
                    key={cameraRun}
                    onDone={(t) => setTranscript(t)}
                    onSkip={() => {
                      setUseCamera(false);
                      setTranscript(null);
                    }}
                  />
                </Suspense>
              ) : (
                <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.02] px-3.5 py-2.5 text-[12.5px] text-zinc-400">
                  <span>Presence check skipped</span>
                  <button
                    type="button"
                    onClick={() => {
                      setUseCamera(true);
                      setCameraRun((n) => n + 1);
                    }}
                    className="flex items-center gap-1.5 font-medium text-zinc-200 hover:text-white"
                  >
                    <ScanFace className="h-3.5 w-3.5" aria-hidden />
                    Use the camera
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={!canConfirm && !prepareFailed}
              onClick={() => (prepareFailed ? prepare() : void runPasskey())}
              className={`mt-4 flex w-full items-center justify-center gap-2.5 rounded-xl px-4 py-3.5 text-[14.5px] font-semibold transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                canConfirm || prepareFailed
                  ? "bg-control text-white shadow-[0_10px_30px_-10px_rgba(255, 77, 0,0.7)] hover:bg-accent active:scale-[0.99]"
                  : "cursor-not-allowed bg-white/[0.05] text-zinc-500"
              }`}
            >
              {working || (faceGateOpen && !prepared && !prepareFailed) ? (
                <Loader2 className="h-5 w-5 motion-safe:animate-spin" aria-hidden />
              ) : (
                <Fingerprint className="h-5 w-5" aria-hidden />
              )}
              {confirmLabel}
            </button>
            {prepareFailed && <p className="mt-2 text-center text-[12px] text-rose-300">{prepareFailed}</p>}
          </section>
        )}

        {unavailableReason && method === "passkey" && (
          <div className="relative mt-5 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3.5 text-[12.5px] leading-relaxed text-zinc-400">
            <p className="flex items-center gap-2 font-medium text-zinc-200">
              <Fingerprint className="h-4 w-4 text-zinc-500" aria-hidden />
              Passkey sign-in isn’t available here
            </p>
            <p className="mt-1">
              {unavailableReason === "embedded"
                ? "This page is shown inside another site, which blocks the camera and passkeys. Open WorkBenchQ in its own tab to use them."
                : unavailableReason === "browser"
                  ? "This browser doesn’t support passkeys. Use an up-to-date Chrome, Safari, Edge or Firefox, or sign in below."
                  : "Passkey sign-in isn’t switched on for this server yet. Use Google or email for now."}
            </p>
            {unavailableReason === "embedded" && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex items-center gap-1.5 font-semibold text-white hover:underline"
              >
                Open in a new tab <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              </a>
            )}
          </div>
        )}

        {support && method === "google" && (
          <section
            id="wb-auth-panel-google"
            role="tabpanel"
            aria-labelledby="wb-auth-tab-google"
            className="relative mt-5 motion-safe:animate-[wb-panel-in_220ms_cubic-bezier(.2,.8,.2,1)]"
          >
            <p className="mb-4 text-[13px] leading-relaxed text-zinc-400">
              {tab === "signup"
                ? "Use your Google account. We only see your name and email."
                : "Sign in with the Google account you used before."}
            </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleGoogle()}
                  className="flex w-full items-center justify-center gap-2.5 rounded-xl bg-white px-4 py-3 text-sm font-semibold text-[#0B0B0F] transition-colors hover:bg-zinc-200 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  {googleLoading ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> : <GoogleMark />}
                  {googleLoading ? "Opening Google…" : "Continue with Google"}
                </button>
          </section>
        )}

        {support && method === "email" && (
          <section
            id="wb-auth-panel-email"
            role="tabpanel"
            aria-labelledby="wb-auth-tab-email"
            className="relative mt-5 motion-safe:animate-[wb-panel-in_220ms_cubic-bezier(.2,.8,.2,1)]"
          >
                <form onSubmit={(e) => void handleEmail(e)} className="space-y-3.5" noValidate>
                  {tab === "signup" && (
                    <Field id="wb-auth-name" label="Full name" icon={UserIcon}>
                      <input
                        id="wb-auth-name"
                        type="text"
                        autoComplete="name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Ada Lovelace"
                        className={inputClass}
                      />
                    </Field>
                  )}
                  <Field id="wb-auth-email" label="Email" icon={Mail}>
                    <input
                      id="wb-auth-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@company.com"
                      className={inputClass}
                    />
                  </Field>
                  <Field
                    id="wb-auth-password"
                    label="Password"
                    icon={Lock}
                    aside={
                      tab === "signin" ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleReset()}
                          className="text-[12px] font-medium text-zinc-400 hover:text-white disabled:opacity-50"
                        >
                          Forgot password?
                        </button>
                      ) : undefined
                    }
                  >
                    <input
                      id="wb-auth-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete={tab === "signup" ? "new-password" : "current-password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={tab === "signup" ? "At least 6 characters" : "Your password"}
                      className={`${inputClass} pr-11`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-zinc-500 hover:text-white"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </Field>
                  {tab === "signup" && (
                    <Field id="wb-auth-confirm" label="Confirm password" icon={Lock}>
                      <input
                        id="wb-auth-confirm"
                        type={showPassword ? "text" : "password"}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Type it again"
                        className={inputClass}
                      />
                    </Field>
                  )}
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full rounded-xl border border-white/[0.12] bg-white/[0.04] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/[0.08] disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    {emailLoading
                      ? tab === "signup"
                        ? "Creating account…"
                        : "Signing in…"
                      : tab === "signup"
                        ? "Create account with email"
                        : "Sign in with email"}
                  </button>
                </form>
          </section>
        )}

      </div>
    </div>
  );
};
