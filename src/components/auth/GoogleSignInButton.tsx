'use client';

import { useEffect, useRef, useState } from 'react';
import { signIn } from 'next-auth/react';
import { cn } from '@/lib/utils';

export function useGoogleSignIn(setError: (message: string | null) => void) {
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);

  useEffect(() => {
    function restoreButton(event: PageTransitionEvent) {
      if (event.persisted) {
        inFlight.current = false;
        setPending(false);
      }
    }

    window.addEventListener('pageshow', restoreButton);
    return () => window.removeEventListener('pageshow', restoreButton);
  }, []);

  async function start(callbackUrl: string, selectAccount = true) {
    if (inFlight.current) return;

    inFlight.current = true;
    setPending(true);
    setError(null);

    try {
      await signIn('google', { callbackUrl, ...(selectAccount && { prompt: 'select_account' }) });
      // Keep the button pending while the browser leaves for Google.
    } catch {
      inFlight.current = false;
      setPending(false);
      setError('Could not start Google sign-in. Check your connection and try again.');
    }
  }

  return { pending, start };
}

interface GoogleSignInButtonProps {
  label: string;
  pending: boolean;
  disabled?: boolean;
  onClick: () => void;
  className?: string;
}

export function GoogleSignInButton({ label, pending, disabled, onClick, className }: GoogleSignInButtonProps) {
  return (
    <>
      <button
        type="button"
        onClick={onClick}
        disabled={disabled || pending}
        aria-busy={pending}
        className={cn(
          'flex w-full items-center justify-center gap-2.5 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-xs font-semibold text-gray-700 shadow-2xs transition-colors enabled:cursor-pointer enabled:hover:border-gray-300 enabled:hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600',
          disabled && !pending && 'opacity-60',
          pending && 'cursor-wait',
          className,
        )}
      >
        <svg className="shrink-0" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
          <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z" />
          <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z" />
          <path fill="#FBBC05" d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z" />
          <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z" />
        </svg>
        <span>{label}</span>
      </button>
      <span className="sr-only" role="status">{pending ? 'Opening Google sign-in.' : ''}</span>
    </>
  );
}
