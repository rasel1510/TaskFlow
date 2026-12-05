'use client';

import React, { useState } from 'react';
import {
  X,
  Check,
  Sparkles,
  CreditCard,
  ArrowRight,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  Info,
} from 'lucide-react';
import { useToast } from '@/components/ui/Toast';

interface ManagePlanModalProps {
  open: boolean;
  onClose: () => void;
  currentPlan: string;
  teamId?: string;
  onDowngraded: (teamId: string) => void;
}

export default function ManagePlanModal({
  open,
  onClose,
  currentPlan,
  teamId,
  onDowngraded,
}: ManagePlanModalProps) {
  const isPro = currentPlan === 'pro';
  const toast = useToast();

  const [loadingCheckout, setLoadingCheckout] = useState(false);
  const [loadingPortal, setLoadingPortal] = useState(false);
  const [loadingDowngrade, setLoadingDowngrade] = useState(false);

  // Downgrade confirmation state
  const [showDowngradeConfirm, setShowDowngradeConfirm] = useState(false);

  // General feedback
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  if (!open) return null;

  // ─── Pro user tries to pay again: Notify they are already using it ───
  const handleProPaymentAttempt = () => {
    toast.info('You are using it currently', { title: 'Active Plan' });
    setInfoMsg('You are using it currently.');
    setTimeout(() => {
      setInfoMsg(null);
    }, 4000);
  };

  // ─── 1. Action: Upgrade to Pro via Stripe Checkout ───
  const handleUpgradeToPro = async () => {
    if (isPro) {
      handleProPaymentAttempt();
      return;
    }

    setLoadingCheckout(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await fetch('/api/billing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create_checkout_session' }),
      });

      const data = await res.json();
      if (data.alreadyPro) {
        toast.info('You are using it currently', { title: 'Active Plan' });
        setInfoMsg('You are using it currently.');
        setLoadingCheckout(false);
        return;
      }
      if (data.success && data.data?.url) {
        window.location.href = data.data.url;
      } else {
        setErrorMsg(data.error || 'We couldn’t open the payment page. Please try again.');
        setLoadingCheckout(false);
      }
    } catch (err: any) {
      console.error('Stripe Checkout Error:', err);
      setErrorMsg('Check your internet connection and try again.');
      setLoadingCheckout(false);
    }
  };

  // ─── 2. Action: Manage Stripe Subscription via Customer Portal ───
  const handleManageStripePortal = async () => {
    setLoadingPortal(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/billing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_customer_portal_session',
        }),
      });

      const data = await res.json();
      if (data.success && data.data?.url) {
        window.location.href = data.data.url;
      } else {
        setErrorMsg(data.error || 'The billing portal isn’t available right now. Please try again later.');
        setLoadingPortal(false);
      }
    } catch (err: any) {
      console.error('Customer Portal Error:', err);
      setErrorMsg('Check your internet connection and try again.');
      setLoadingPortal(false);
    }
  };

  // ─── 3. Action: Downgrade from Pro to Basic ───
  const handleDowngrade = async () => {
    setLoadingDowngrade(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/billing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'downgrade_to_basic',
          teamId,
        }),
      });

      const data = await res.json();
      if (res.ok && data.success && data.data?.plan === 'basic' && data.data.teamId === teamId && teamId) {
        setSuccessMsg(data.data?.message || 'Your workspace is now on the Basic plan.');
        setShowDowngradeConfirm(false);
        onDowngraded(teamId);
      } else {
        setErrorMsg(data.error || 'Failed to downgrade plan. Please try again.');
      }
    } catch (err) {
      setErrorMsg('Failed to downgrade plan. Please try again.');
    } finally {
      setLoadingDowngrade(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-xs overflow-y-auto animate-fadeIn">
      <div
        className="relative w-full max-w-3xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200/90 dark:border-slate-800 overflow-hidden my-auto transition-all"
        onClick={e => e.stopPropagation()}
      >
        {/* ─── Top Header Bar ─── */}
        <div className="px-5 sm:px-7 py-5 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between">
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            Manage Plan
          </h2>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X size={18} />
          </button>
        </div>

        {/* ─── Alerts / Feedback Banners ─── */}
        {infoMsg && (
          <div className="mx-5 sm:mx-7 mt-4 p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 text-blue-700 dark:text-blue-300 text-xs flex items-center justify-between shadow-2xs animate-fadeIn">
            <div className="flex items-center gap-2">
              <Info size={15} className="shrink-0 text-blue-600 dark:text-blue-400" />
              <span className="font-medium">{infoMsg}</span>
            </div>
            <button onClick={() => setInfoMsg(null)} className="text-xs font-semibold underline ml-2 cursor-pointer">
              Dismiss
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="mx-5 sm:mx-7 mt-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 text-xs flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle size={15} className="shrink-0" />
              <span>{errorMsg}</span>
            </div>
            <button onClick={() => setErrorMsg(null)} className="text-xs font-semibold underline ml-2 cursor-pointer">
              Dismiss
            </button>
          </div>
        )}

        {successMsg && (
          <div className="mx-5 sm:mx-7 mt-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
            <CheckCircle2 size={15} className="shrink-0 text-emerald-500" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* ─── Downgrade Confirmation Warning (If Triggered) ─── */}
        {showDowngradeConfirm && (
          <div className="mx-5 sm:mx-7 mt-4 p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 space-y-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle size={18} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>
                <h4 className="text-xs font-bold text-amber-900 dark:text-amber-200">
                  Are you sure you want to downgrade to Basic?
                </h4>
                <p className="text-[11.5px] text-amber-800/90 dark:text-amber-300/90 mt-1 leading-relaxed">
                  Basic takes effect immediately and Pro renewal stops. This change does not issue a refund. You’ll keep your existing projects and lose access to Pro features.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowDowngradeConfirm(false)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                Keep Pro Plan
              </button>
              <button
                type="button"
                onClick={handleDowngrade}
                disabled={loadingDowngrade}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-60 transition-colors cursor-pointer shadow-xs"
              >
                {loadingDowngrade && <Loader2 size={12} className="animate-spin" />}
                <span>Confirm Downgrade</span>
              </button>
            </div>
          </div>
        )}

        {/* ─── Side-by-Side Plans Comparison (Mobbin UI Architecture) ─── */}
        <div className="p-5 sm:p-7">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

            {/* ═══ CARD 1: Basic Plan ($0) ═══ */}
            <div
              className={`rounded-xl p-5 border-2 relative flex flex-col justify-between transition-all duration-200 ${!isPro
                  ? 'border-emerald-600 dark:border-emerald-500 bg-gradient-to-b from-emerald-50/20 via-white to-white dark:from-emerald-950/20 dark:via-slate-900 dark:to-slate-900 shadow-sm'
                  : 'border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/60'
                }`}
            >
              {!isPro && (
                <span className="absolute -top-3 right-5 bg-emerald-600 text-white text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full shadow-xs flex items-center gap-1">
                  <CheckCircle2 size={11} />
                  Current Plan
                </span>
              )}

              <div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">Basic Plan</h3>
                  <div className="flex items-baseline gap-1 mt-1">
                    <span className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">$0</span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">/ forever</span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 leading-relaxed">
                    Essential features for individuals and small teams starting their project workflows.
                  </p>
                </div>

                {/* Features List */}
                <div className="mt-5 space-y-2.5 pt-4 border-t border-slate-100 dark:border-slate-800/80">
                  <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                    Included Features
                  </div>
                  <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
                    <li className="flex items-center gap-2">
                      <Check size={14} className="text-emerald-500 shrink-0" />
                      <span>Up to 5 active projects</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check size={14} className="text-emerald-500 shrink-0" />
                      <span>Kanban, List & Calendar views</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check size={14} className="text-emerald-500 shrink-0" />
                      <span>Unlimited team task assignments</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check size={14} className="text-emerald-500 shrink-0" />
                      <span>Standard community support</span>
                    </li>
                    <li className="flex items-center gap-2 text-slate-400 dark:text-slate-500 line-through">
                      <X size={14} className="shrink-0" />
                      <span>TaskFlow AI Copilot</span>
                    </li>
                    <li className="flex items-center gap-2 text-slate-400 dark:text-slate-500 line-through">
                      <X size={14} className="shrink-0" />
                      <span>FlowSync MCP Server</span>
                    </li>
                  </ul>
                </div>
              </div>

              {/* Action */}
              <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800">
                {!isPro ? (
                  <button
                    disabled
                    className="w-full py-2.5 px-4 rounded-lg text-xs font-semibold text-slate-500 bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 cursor-default"
                  >
                    Active Plan
                  </button>
                ) : (
                  <button
                    onClick={() => setShowDowngradeConfirm(true)}
                    className="w-full py-2.5 px-4 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 bg-transparent hover:bg-rose-50 dark:hover:bg-rose-950/30 border border-slate-200 dark:border-slate-700 hover:border-rose-200 dark:hover:border-rose-800 transition-colors cursor-pointer"
                  >
                    Downgrade to Basic
                  </button>
                )}
              </div>
            </div>

            {/* ═══ CARD 2: Pro Plan ($20 / month) — Highlighted ═══ */}
            <div
              className={`rounded-xl p-5 border-2 relative flex flex-col justify-between transition-all duration-200 ${isPro
                  ? 'border-emerald-600 dark:border-emerald-500 bg-gradient-to-b from-emerald-50/20 via-white to-white dark:from-emerald-950/20 dark:via-slate-900 dark:to-slate-900 shadow-sm'
                  : 'border-[#2563EB] bg-gradient-to-b from-blue-50/40 via-white to-white dark:from-blue-950/20 dark:via-slate-900 dark:to-slate-900 shadow-md ring-1 ring-blue-600/30'
                }`}
            >
              {/* Floating Pill on Top */}
              <span
                className={`absolute -top-3 right-5 text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full shadow-xs flex items-center gap-1 ${isPro
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[#2563EB] text-white'
                  }`}
              >
                {isPro ? (
                  <>
                    <CheckCircle2 size={11} />
                    Current Plan
                  </>
                ) : (
                  <>
                    <Sparkles size={11} />
                    Most Popular
                  </>
                )}
              </span>

              <div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">Pro Plan</h3>
                  <div className="flex items-baseline gap-1 mt-1">
                    <span className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">$20.00</span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">/ month</span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 leading-relaxed">
                    Full power for growing teams: unlimited capacity, AI Copilot, MCP Server, and priority support.
                  </p>
                </div>

                {/* Features List */}
                <div className="mt-5 space-y-2.5 pt-4 border-t border-slate-100 dark:border-slate-800/80">
                  <div className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 uppercase tracking-wider">
                    Everything in Basic, plus:
                  </div>
                  <ul className="space-y-2 text-xs text-slate-700 dark:text-slate-200">
                    <li className="flex items-center gap-2">
                      <Check size={14} className="text-[#2563EB] shrink-0" />
                      <span className="font-semibold text-slate-900 dark:text-white">Unlimited projects & sprints</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check size={14} className="text-[#2563EB] shrink-0" />
                      <span className="font-semibold text-slate-900 dark:text-white">TaskFlow AI Copilot Autopilot</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check size={14} className="text-[#2563EB] shrink-0" />
                      <span>FlowSync MCP Server Integration</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check size={14} className="text-[#2563EB] shrink-0" />
                      <span>Unlimited company members & roles</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check size={14} className="text-[#2563EB] shrink-0" />
                      <span>Tax-compliant Stripe invoices & receipts</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check size={14} className="text-[#2563EB] shrink-0" />
                      <span>Dedicated 24/7 priority engineering support</span>
                    </li>
                  </ul>
                </div>
              </div>

              {/* Action */}
              <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800">
                {!isPro ? (
                  <button
                    onClick={handleUpgradeToPro}
                    disabled={loadingCheckout}
                    className="w-full py-2.5 px-4 rounded-lg text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] transition-all cursor-pointer shadow-xs flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    {loadingCheckout ? (
                      <>
                        <Loader2 size={13} className="animate-spin" />
                        <span>Redirecting to Stripe...</span>
                      </>
                    ) : (
                      <>
                        <CreditCard size={14} />
                        <span>Go to payment</span>
                        <ArrowRight size={13} />
                      </>
                    )}
                  </button>
                ) : (
                  <button
                    onClick={handleManageStripePortal}
                    disabled={loadingPortal}
                    className="w-full py-2.5 px-4 rounded-lg text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] transition-all cursor-pointer shadow-xs flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    {loadingPortal ? <Loader2 size={13} className="animate-spin" /> : <CreditCard size={14} />}
                    <span>{loadingPortal ? 'Opening Stripe…' : 'Manage billing'}</span>
                  </button>
                )}
              </div>
            </div>

          </div>

        </div>

      </div>
    </div>
  );
}
