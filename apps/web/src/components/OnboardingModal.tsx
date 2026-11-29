'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  Eye,
  EyeOff,
  Globe,
  Layers,
  Loader2,
  Lock,
  Mail,
  Moon,
  RefreshCw,
  Server,
  Shield,
  Sparkles,
  Sun,
  User,
  X,
} from 'lucide-react';
import {
  checkHandle,
  completeSignup,
  login,
  startSignup,
  verifySignup,
  type AuthSession,
} from '@/lib/api';

export interface OnboardingModalProps {
  isOpen: boolean;
  onClose?: () => void;
  onComplete: (session: AuthSession) => void;
  initialScreen?: number;
}

export type LayoutDensity = 'comfortable' | 'compact';
export type AppTheme = 'dark' | 'light';

export default function OnboardingModal({
  isOpen,
  onClose,
  onComplete,
  initialScreen = 1,
}: OnboardingModalProps) {
  const [screen, setScreen] = useState<number>(initialScreen);

  // Form states
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState<string[]>(['', '', '', '', '', '']);
  const [verificationToken, setVerificationToken] = useState('');
  const [resendTimer, setResendTimer] = useState(30);
  const [canResend, setCanResend] = useState(false);

  // Handle state
  const [handle, setHandle] = useState('');
  const [handleChecking, setHandleChecking] = useState(false);
  const [handleAvailable, setHandleAvailable] = useState<boolean | null>(null);
  const [handleSuggestion, setHandleSuggestion] = useState<string | null>(null);

  // Credentials state
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Preferences
  const [density, setDensity] = useState<LayoutDensity>('comfortable');
  const [theme, setTheme] = useState<AppTheme>('dark');
  const [connectedProviders, setConnectedProviders] = useState<string[]>([]);
  const [aiSuperpowers, setAiSuperpowers] = useState({
    autoCategorization: true,
    smartReplyPills: true,
    trackerShield: true,
  });

  // Sign In state (Screen 10)
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Status & loading
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const otpInputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const handleCheckTimer = useRef<NodeJS.Timeout | null>(null);
  const resendIntervalRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (isOpen) {
      setScreen(initialScreen);
      setErrorMessage(null);
    }
  }, [isOpen, initialScreen]);

  // Resend OTP countdown timer
  useEffect(() => {
    if (screen === 3) {
      setResendTimer(30);
      setCanResend(false);
      if (resendIntervalRef.current) clearInterval(resendIntervalRef.current);
      resendIntervalRef.current = setInterval(() => {
        setResendTimer((prev) => {
          if (prev <= 1) {
            if (resendIntervalRef.current) clearInterval(resendIntervalRef.current);
            setCanResend(true);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } else {
      if (resendIntervalRef.current) clearInterval(resendIntervalRef.current);
    }
    return () => {
      if (resendIntervalRef.current) clearInterval(resendIntervalRef.current);
    };
  }, [screen]);

  // Real-time handle checker with debounce
  useEffect(() => {
    if (screen !== 4) return;
    const clean = handle.trim().toLowerCase().replace(/^@+/, '');
    if (!clean || clean.length < 3) {
      setHandleAvailable(null);
      setHandleSuggestion(null);
      setHandleChecking(false);
      return;
    }

    setHandleChecking(true);
    setHandleAvailable(null);
    if (handleCheckTimer.current) clearTimeout(handleCheckTimer.current);

    handleCheckTimer.current = setTimeout(async () => {
      try {
        const result = await checkHandle(clean);
        setHandleAvailable(result.available);
        setHandleSuggestion(result.suggestion ?? null);
      } catch {
        setHandleAvailable(true);
      } finally {
        setHandleChecking(false);
      }
    }, 280);

    return () => {
      if (handleCheckTimer.current) clearTimeout(handleCheckTimer.current);
    };
  }, [handle, screen]);

  // Screen 2: Submit Email
  const handleStartSignup = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@') || !cleanEmail.includes('.')) {
      setErrorMessage('Please enter a valid email address');
      return;
    }
    setErrorMessage(null);
    setLoading(true);
    try {
      await startSignup(cleanEmail);
      setScreen(3);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to send verification code');
    } finally {
      setLoading(false);
    }
  };

  // Screen 3: OTP Input Handlers
  const handleOtpChange = (index: number, value: string) => {
    if (value.length > 1) {
      // Handle paste in individual box
      handleOtpPaste(value);
      return;
    }
    const cleanChar = value.replace(/\D/g, '');
    const nextOtp = [...otp];
    nextOtp[index] = cleanChar;
    setOtp(nextOtp);

    if (cleanChar && index < 5) {
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otp[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    }
  };

  const handleOtpPaste = (pastedText: string) => {
    const digits = pastedText.replace(/\D/g, '').slice(0, 6);
    if (!digits) return;
    const nextOtp = [...otp];
    for (let i = 0; i < 6; i++) {
      nextOtp[i] = digits[i] || '';
    }
    setOtp(nextOtp);
    const nextFocusIndex = Math.min(digits.length, 5);
    otpInputRefs.current[nextFocusIndex]?.focus();

    if (digits.length === 6) {
      void triggerVerifyOtp(digits);
    }
  };

  const triggerVerifyOtp = async (codeString?: string) => {
    const code = codeString ?? otp.join('');
    if (code.length !== 6) {
      setErrorMessage('Please enter the 6-digit verification code');
      return;
    }
    setErrorMessage(null);
    setLoading(true);
    try {
      const res = await verifySignup(email, code);
      setVerificationToken(res.verificationToken);
      // Prepopulate handle candidate from email prefix if empty
      if (!handle) {
        const candidate = email.split('@')[0]?.replace(/[^a-z0-9]/gi, '').toLowerCase();
        if (candidate && candidate.length >= 3) {
          setHandle(candidate.slice(0, 20));
        }
      }
      setScreen(4);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Invalid verification code');
    } finally {
      setLoading(false);
    }
  };

  const handleResendCode = async () => {
    if (!canResend || loading) return;
    setErrorMessage(null);
    setLoading(true);
    try {
      await startSignup(email);
      setResendTimer(30);
      setCanResend(false);
      if (resendIntervalRef.current) clearInterval(resendIntervalRef.current);
      resendIntervalRef.current = setInterval(() => {
        setResendTimer((prev) => {
          if (prev <= 1) {
            if (resendIntervalRef.current) clearInterval(resendIntervalRef.current);
            setCanResend(true);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to resend code');
    } finally {
      setLoading(false);
    }
  };

  // Screen 4: Confirm Handle
  const handleConfirmHandle = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanHandle = handle.trim().toLowerCase().replace(/^@+/, '');
    if (!cleanHandle || cleanHandle.length < 3) {
      setErrorMessage('Handle must be at least 3 characters');
      return;
    }
    if (handleAvailable === false) {
      setErrorMessage('This handle is unavailable. Choose another handle.');
      return;
    }
    setErrorMessage(null);
    setScreen(5);
  };

  // Screen 5: Complete Account Creation
  const handleCompleteAccount = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!displayName.trim()) {
      setErrorMessage('Please enter your display name');
      return;
    }
    if (password.length < 6) {
      setErrorMessage('Password must be at least 6 characters long');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match');
      return;
    }

    setErrorMessage(null);
    setLoading(true);
    try {
      await completeSignup({
        email,
        verificationToken,
        handle: handle.trim().toLowerCase().replace(/^@+/, ''),
        name: displayName.trim(),
        password,
        preferences: {
          density,
          theme,
          aiSuperpowers: aiSuperpowers.autoCategorization,
        },
      });
      setScreen(6);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Account creation failed');
    } finally {
      setLoading(false);
    }
  };

  // Screen 6: Connect accounts toggle
  const toggleProvider = (id: string) => {
    setConnectedProviders((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  // Screen 10: Sign In
  const handleLoginSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanId = loginIdentifier.trim().toLowerCase();
    if (!cleanId) {
      setErrorMessage('Please enter your email or sovereign handle');
      return;
    }
    if (!loginPassword) {
      setErrorMessage('Please enter your password');
      return;
    }
    setErrorMessage(null);
    setLoading(true);
    try {
      const session = await login(cleanId, loginPassword);
      onComplete(session);
      if (onClose) onClose();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setLoading(false);
    }
  };

  // Screen 9: Final CTA
  const handleOpenMailbox = () => {
    const cleanHandle = handle.trim().toLowerCase().replace(/^@+/, '') || 'founder-1';
    const finalSession: AuthSession = {
      token: 'qm_sess_' + Date.now().toString(36),
      user: {
        id: cleanHandle,
        email: `${cleanHandle}@quantmail.in`,
        handle: cleanHandle,
        name: displayName || cleanHandle,
        createdAt: new Date().toISOString(),
      },
    };
    onComplete(finalSession);
    if (onClose) onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      className="onboarding-backdrop"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        background: 'rgba(0, 0, 0, 0.88)',
        backdropFilter: 'blur(12px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        fontFamily:
          'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      }}
    >
      <div
        className="onboarding-card"
        style={{
          width: '100%',
          maxWidth: '520px',
          background: '#16181C',
          border: '1px solid #2F3336',
          borderRadius: '16px',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.65)',
          color: '#EFF3F4',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          position: 'relative',
        }}
      >
        {/* Header bar with Stepper dots or Back button */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '16px 20px 8px 20px',
            borderBottom: '1px solid rgba(47, 51, 54, 0.4)',
          }}
        >
          {screen > 1 && screen !== 9 ? (
            <button
              type="button"
              onClick={() => {
                setErrorMessage(null);
                if (screen === 10) setScreen(1);
                else setScreen((prev) => Math.max(1, prev - 1));
              }}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#71767B',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                fontSize: '13px',
                padding: '4px 6px',
                borderRadius: '6px',
              }}
            >
              <ChevronLeft size={16} />
              <span>Back</span>
            </button>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span
                style={{
                  width: '24px',
                  height: '24px',
                  borderRadius: '6px',
                  background: 'linear-gradient(135deg, #1D9BF0 0%, #0C7ABF 100%)',
                  display: 'grid',
                  placeItems: 'center',
                  fontWeight: 800,
                  fontSize: '13px',
                  color: '#FFFFFF',
                }}
              >
                Q
              </span>
              <span style={{ fontSize: '12px', fontWeight: 700, color: '#71767B', letterSpacing: '0.04em' }}>
                QUANTMAIL
              </span>
            </div>
          )}

          {/* Stepper indicator for creation flow */}
          {screen >= 2 && screen <= 9 ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
              {[2, 3, 4, 5, 6, 7, 8, 9].map((stepNumber) => (
                <div
                  key={stepNumber}
                  style={{
                    width: stepNumber === screen ? '16px' : '6px',
                    height: '6px',
                    borderRadius: '3px',
                    background:
                      stepNumber === screen
                        ? '#1D9BF0'
                        : stepNumber < screen
                        ? '#EFF3F4'
                        : '#2F3336',
                    transition: 'all 200ms ease',
                  }}
                />
              ))}
            </div>
          ) : null}

          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#71767B',
                cursor: 'pointer',
                padding: '4px',
                borderRadius: '6px',
                display: 'grid',
                placeItems: 'center',
              }}
              title="Close"
            >
              <X size={16} />
            </button>
          ) : (
            <div style={{ width: '24px' }} />
          )}
        </div>

        {/* Global Error Banner */}
        {errorMessage ? (
          <div
            style={{
              margin: '12px 20px 0 20px',
              padding: '10px 14px',
              borderRadius: '8px',
              background: 'rgba(239, 68, 68, 0.12)',
              border: '1px solid rgba(239, 68, 68, 0.35)',
              color: '#F87171',
              fontSize: '12.5px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <Shield size={14} style={{ flexShrink: 0 }} />
            <span>{errorMessage}</span>
          </div>
        ) : null}

        {/* Screen Content */}
        <div style={{ padding: '24px 28px 28px 28px' }}>
          {/* ==============================================================
              SCREEN 1: Welcome / Get Started
             ============================================================== */}
          {screen === 1 ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
              <div
                style={{
                  width: '54px',
                  height: '54px',
                  borderRadius: '14px',
                  background: 'linear-gradient(135deg, #1D9BF0 0%, #0B6EA8 100%)',
                  display: 'grid',
                  placeItems: 'center',
                  marginBottom: '18px',
                  boxShadow: '0 8px 28px rgba(29, 155, 240, 0.35)',
                }}
              >
                <Mail size={28} color="#FFFFFF" />
              </div>

              <h1
                style={{
                  fontSize: '24px',
                  fontWeight: 700,
                  letterSpacing: '-0.02em',
                  color: '#EFF3F4',
                  marginBottom: '8px',
                }}
              >
                Meet QuantMail
              </h1>
              <p
                style={{
                  fontSize: '14px',
                  color: '#71767B',
                  lineHeight: '1.5',
                  maxWidth: '360px',
                  marginBottom: '28px',
                }}
              >
                Sovereign AI email designed for focus, speed, and privacy.
              </p>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  width: '100%',
                  marginBottom: '24px',
                  background: '#000000',
                  border: '1px solid #2F3336',
                  borderRadius: '12px',
                  padding: '14px 16px',
                  textAlign: 'left',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Shield size={16} color="#1D9BF0" />
                  <span style={{ fontSize: '12.5px', color: '#EFF3F4', fontWeight: 500 }}>
                    100% sovereign AES-256 local encryption
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Sparkles size={16} color="#1D9BF0" />
                  <span style={{ fontSize: '12.5px', color: '#EFF3F4', fontWeight: 500 }}>
                    Learned triage with zero cloud training on your mail
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Globe size={16} color="#1D9BF0" />
                  <span style={{ fontSize: '12.5px', color: '#EFF3F4', fontWeight: 500 }}>
                    Native @quantmail.in handle with custom domain support
                  </span>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', width: '100%' }}>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMessage(null);
                    setScreen(2);
                  }}
                  style={{
                    width: '100%',
                    height: '42px',
                    borderRadius: '9px',
                    background: '#1D9BF0',
                    border: 'none',
                    color: '#FFFFFF',
                    fontWeight: 600,
                    fontSize: '14px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    transition: 'filter 150ms ease',
                  }}
                  onMouseOver={(e) => (e.currentTarget.style.filter = 'brightness(1.08)')}
                  onMouseOut={(e) => (e.currentTarget.style.filter = 'brightness(1.0)')}
                >
                  <span>Create account</span>
                  <ArrowRight size={16} />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setErrorMessage(null);
                    setScreen(10);
                  }}
                  style={{
                    width: '100%',
                    height: '40px',
                    borderRadius: '9px',
                    background: 'transparent',
                    border: '1px solid #2F3336',
                    color: '#EFF3F4',
                    fontWeight: 600,
                    fontSize: '13.5px',
                    cursor: 'pointer',
                    transition: 'background 140ms ease',
                  }}
                  onMouseOver={(e) => (e.currentTarget.style.background = '#2F333644')}
                  onMouseOut={(e) => (e.currentTarget.style.background = 'transparent')}
                >
                  Sign in
                </button>
              </div>
            </div>
          ) : null}

          {/* ==============================================================
              SCREEN 2: Enter Email Address
             ============================================================== */}
          {screen === 2 ? (
            <div>
              <div style={{ marginBottom: '20px' }}>
                <h2 style={{ fontSize: '20px', fontWeight: 700, color: '#EFF3F4', marginBottom: '6px' }}>
                  What is your email?
                </h2>
                <p style={{ fontSize: '13.5px', color: '#71767B', lineHeight: '1.45' }}>
                  We will send a 6-digit verification code to verify your identity.
                </p>
              </div>

              <form onSubmit={handleStartSignup}>
                <div style={{ marginBottom: '20px' }}>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '11px',
                      fontFamily: 'ui-monospace, monospace',
                      color: '#71767B',
                      textTransform: 'uppercase',
                      marginBottom: '6px',
                      letterSpacing: '0.04em',
                    }}
                  >
                    Email address
                  </label>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      background: '#000000',
                      border: '1px solid #2F3336',
                      borderRadius: '8px',
                      padding: '0 12px',
                    }}
                  >
                    <Mail size={16} color="#71767B" />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      autoFocus
                      required
                      style={{
                        flex: 1,
                        background: 'transparent',
                        border: 'none',
                        color: '#EFF3F4',
                        padding: '11px 10px',
                        fontSize: '14px',
                        outline: 'none',
                      }}
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading || !email.trim()}
                  style={{
                    width: '100%',
                    height: '42px',
                    borderRadius: '8px',
                    background: '#1D9BF0',
                    border: 'none',
                    color: '#FFFFFF',
                    fontWeight: 600,
                    fontSize: '14px',
                    cursor: loading || !email.trim() ? 'not-allowed' : 'pointer',
                    opacity: loading || !email.trim() ? 0.6 : 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                  }}
                >
                  {loading ? <Loader2 size={16} className="animate-spin" /> : null}
                  <span>Continue with Email</span>
                  {!loading ? <ArrowRight size={16} /> : null}
                </button>
              </form>
            </div>
          ) : null}

          {/* ==============================================================
              SCREEN 3: Verification Code (6-Digit OTP)
             ============================================================== */}
          {screen === 3 ? (
            <div>
              <div style={{ marginBottom: '20px' }}>
                <h2 style={{ fontSize: '20px', fontWeight: 700, color: '#EFF3F4', marginBottom: '6px' }}>
                  Check your inbox
                </h2>
                <p style={{ fontSize: '13px', color: '#71767B', lineHeight: '1.45' }}>
                  Enter the 6-digit verification code sent to{' '}
                  <span style={{ color: '#EFF3F4', fontWeight: 600 }}>{email}</span>.
                </p>
              </div>

              {/* 6-box OTP input */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'center',
                  gap: '8px',
                  marginBottom: '24px',
                }}
                onPaste={(e) => {
                  e.preventDefault();
                  handleOtpPaste(e.clipboardData.getData('text'));
                }}
              >
                {otp.map((digit, idx) => (
                  <input
                    key={idx}
                    ref={(el) => {
                      otpInputRefs.current[idx] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    maxLength={1}
                    value={digit}
                    onChange={(e) => handleOtpChange(idx, e.target.value)}
                    onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                    autoFocus={idx === 0}
                    style={{
                      width: '44px',
                      height: '52px',
                      background: '#000000',
                      border: `1.5px solid ${digit ? '#1D9BF0' : '#2F3336'}`,
                      borderRadius: '8px',
                      color: '#EFF3F4',
                      fontSize: '22px',
                      fontWeight: 700,
                      textAlign: 'center',
                      fontFamily: 'ui-monospace, monospace',
                      outline: 'none',
                      transition: 'border-color 140ms ease',
                    }}
                  />
                ))}
              </div>

              <button
                type="button"
                onClick={() => triggerVerifyOtp()}
                disabled={loading || otp.join('').length !== 6}
                style={{
                  width: '100%',
                  height: '42px',
                  borderRadius: '8px',
                  background: '#1D9BF0',
                  border: 'none',
                  color: '#FFFFFF',
                  fontWeight: 600,
                  fontSize: '14px',
                  cursor: loading || otp.join('').length !== 6 ? 'not-allowed' : 'pointer',
                  opacity: loading || otp.join('').length !== 6 ? 0.6 : 1,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  marginBottom: '16px',
                }}
              >
                {loading ? <Loader2 size={16} className="animate-spin" /> : null}
                <span>Verify code</span>
                {!loading ? <Check size={16} /> : null}
              </button>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  fontSize: '12.5px',
                  color: '#71767B',
                }}
              >
                <span>Did not receive code?</span>
                {canResend ? (
                  <button
                    type="button"
                    onClick={handleResendCode}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: '#1D9BF0',
                      fontWeight: 600,
                      cursor: 'pointer',
                      padding: 0,
                    }}
                  >
                    Resend code
                  </button>
                ) : (
                  <span>Resend in {resendTimer}s</span>
                )}
              </div>
            </div>
          ) : null}

          {/* ==============================================================
              SCREEN 4: Claim Your Sovereign @quantmail.in Handle
             ============================================================== */}
          {screen === 4 ? (
            <div>
              <div style={{ marginBottom: '20px' }}>
                <h2 style={{ fontSize: '20px', fontWeight: 700, color: '#EFF3F4', marginBottom: '6px' }}>
                  Claim your sovereign handle
                </h2>
                <p style={{ fontSize: '13.5px', color: '#71767B', lineHeight: '1.45' }}>
                  Pick your unique username on the sovereign QuantMail network.
                </p>
              </div>

              <form onSubmit={handleConfirmHandle}>
                <div style={{ marginBottom: '20px' }}>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '11px',
                      fontFamily: 'ui-monospace, monospace',
                      color: '#71767B',
                      textTransform: 'uppercase',
                      marginBottom: '6px',
                      letterSpacing: '0.04em',
                    }}
                  >
                    QuantMail Address
                  </label>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      background: '#000000',
                      border: `1.5px solid ${
                        handleAvailable === true
                          ? '#10B981'
                          : handleAvailable === false
                          ? '#EF4444'
                          : '#2F3336'
                      }`,
                      borderRadius: '8px',
                      padding: '0 12px',
                    }}
                  >
                    <User size={16} color="#71767B" />
                    <input
                      type="text"
                      value={handle}
                      onChange={(e) => setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ''))}
                      placeholder="handle"
                      autoFocus
                      required
                      style={{
                        flex: 1,
                        background: 'transparent',
                        border: 'none',
                        color: '#EFF3F4',
                        padding: '11px 8px',
                        fontSize: '14px',
                        fontWeight: 600,
                        outline: 'none',
                      }}
                    />
                    <span
                      style={{
                        color: '#71767B',
                        fontSize: '13.5px',
                        fontFamily: 'ui-monospace, monospace',
                        fontWeight: 500,
                      }}
                    >
                      @quantmail.in
                    </span>
                  </div>

                  {/* Status badge */}
                  <div style={{ marginTop: '8px', minHeight: '22px', display: 'flex', alignItems: 'center' }}>
                    {handleChecking ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#71767B' }}>
                        <Loader2 size={13} className="animate-spin" />
                        <span>Checking availability...</span>
                      </div>
                    ) : handleAvailable === true ? (
                      <div
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          fontSize: '12px',
                          fontWeight: 600,
                          color: '#10B981',
                          background: 'rgba(16, 185, 129, 0.12)',
                          padding: '3px 8px',
                          borderRadius: '6px',
                        }}
                      >
                        <Check size={13} />
                        <span>Available</span>
                      </div>
                    ) : handleAvailable === false ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            fontSize: '12px',
                            fontWeight: 600,
                            color: '#EF4444',
                            background: 'rgba(239, 68, 68, 0.12)',
                            padding: '3px 8px',
                            borderRadius: '6px',
                          }}
                        >
                          <X size={13} />
                          <span>Taken</span>
                        </div>
                        {handleSuggestion ? (
                          <button
                            type="button"
                            onClick={() => setHandle(handleSuggestion)}
                            style={{
                              background: '#2F3336',
                              border: 'none',
                              color: '#EFF3F4',
                              fontSize: '11.5px',
                              padding: '3px 8px',
                              borderRadius: '6px',
                              cursor: 'pointer',
                            }}
                          >
                            Try {handleSuggestion}
                          </button>
                        ) : null}
                      </div>
                    ) : (
                      <span style={{ fontSize: '12px', color: '#71767B' }}>
                        Use 3-30 letters, numbers, hyphens or periods.
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={!handle || handleAvailable !== true}
                  style={{
                    width: '100%',
                    height: '42px',
                    borderRadius: '8px',
                    background: '#1D9BF0',
                    border: 'none',
                    color: '#FFFFFF',
                    fontWeight: 600,
                    fontSize: '14px',
                    cursor: !handle || handleAvailable !== true ? 'not-allowed' : 'pointer',
                    opacity: !handle || handleAvailable !== true ? 0.6 : 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                  }}
                >
                  <span>Continue</span>
                  <ArrowRight size={16} />
                </button>
              </form>
            </div>
          ) : null}

          {/* ==============================================================
              SCREEN 5: Name & Password
             ============================================================== */}
          {screen === 5 ? (
            <div>
              <div style={{ marginBottom: '18px' }}>
                <h2 style={{ fontSize: '20px', fontWeight: 700, color: '#EFF3F4', marginBottom: '6px' }}>
                  Set up your credentials
                </h2>
                <p style={{ fontSize: '13px', color: '#71767B', lineHeight: '1.45' }}>
                  Create your display profile and master vault password.
                </p>
              </div>

              <form onSubmit={handleCompleteAccount}>
                <div style={{ marginBottom: '14px' }}>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '11px',
                      fontFamily: 'ui-monospace, monospace',
                      color: '#71767B',
                      textTransform: 'uppercase',
                      marginBottom: '6px',
                      letterSpacing: '0.04em',
                    }}
                  >
                    Full Name (Display Name)
                  </label>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      background: '#000000',
                      border: '1px solid #2F3336',
                      borderRadius: '8px',
                      padding: '0 12px',
                    }}
                  >
                    <User size={16} color="#71767B" />
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Jane Doe"
                      autoFocus
                      required
                      style={{
                        flex: 1,
                        background: 'transparent',
                        border: 'none',
                        color: '#EFF3F4',
                        padding: '10px 8px',
                        fontSize: '13.5px',
                        outline: 'none',
                      }}
                    />
                  </div>
                </div>

                <div style={{ marginBottom: '14px' }}>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '11px',
                      fontFamily: 'ui-monospace, monospace',
                      color: '#71767B',
                      textTransform: 'uppercase',
                      marginBottom: '6px',
                      letterSpacing: '0.04em',
                    }}
                  >
                    Master Password
                  </label>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      background: '#000000',
                      border: '1px solid #2F3336',
                      borderRadius: '8px',
                      padding: '0 12px',
                    }}
                  >
                    <Lock size={16} color="#71767B" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="At least 6 characters"
                      required
                      style={{
                        flex: 1,
                        background: 'transparent',
                        border: 'none',
                        color: '#EFF3F4',
                        padding: '10px 8px',
                        fontSize: '13.5px',
                        outline: 'none',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: '#71767B',
                        cursor: 'pointer',
                        padding: '4px',
                      }}
                    >
                      {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>

                <div style={{ marginBottom: '20px' }}>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '11px',
                      fontFamily: 'ui-monospace, monospace',
                      color: '#71767B',
                      textTransform: 'uppercase',
                      marginBottom: '6px',
                      letterSpacing: '0.04em',
                    }}
                  >
                    Confirm Password
                  </label>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      background: '#000000',
                      border: '1px solid #2F3336',
                      borderRadius: '8px',
                      padding: '0 12px',
                    }}
                  >
                    <Lock size={16} color="#71767B" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      required
                      style={{
                        flex: 1,
                        background: 'transparent',
                        border: 'none',
                        color: '#EFF3F4',
                        padding: '10px 8px',
                        fontSize: '13.5px',
                        outline: 'none',
                      }}
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading || !displayName || !password || password !== confirmPassword}
                  style={{
                    width: '100%',
                    height: '42px',
                    borderRadius: '8px',
                    background: '#1D9BF0',
                    border: 'none',
                    color: '#FFFFFF',
                    fontWeight: 600,
                    fontSize: '14px',
                    cursor:
                      loading || !displayName || !password || password !== confirmPassword
                        ? 'not-allowed'
                        : 'pointer',
                    opacity:
                      loading || !displayName || !password || password !== confirmPassword
                        ? 0.6
                        : 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                  }}
                >
                  {loading ? <Loader2 size={16} className="animate-spin" /> : null}
                  <span>Create Sovereign Account</span>
                  {!loading ? <Check size={16} /> : null}
                </button>
              </form>
            </div>
          ) : null}

          {/* ==============================================================
              SCREEN 6: Connect Existing Accounts (Optional)
             ============================================================== */}
          {screen === 6 ? (
            <div>
              <div style={{ marginBottom: '18px' }}>
                <h2 style={{ fontSize: '20px', fontWeight: 700, color: '#EFF3F4', marginBottom: '6px' }}>
                  Connect existing accounts
                </h2>
                <p style={{ fontSize: '13px', color: '#71767B', lineHeight: '1.45' }}>
                  Optional: Sync your existing inboxes into your sovereign QuantMail vault.
                </p>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '22px' }}>
                {[
                  {
                    id: 'gmail',
                    name: 'Google Workspace / Gmail',
                    desc: 'OAuth sync with local AES-256 encryption',
                    icon: Mail,
                  },
                  {
                    id: 'outlook',
                    name: 'Microsoft 365 / Outlook',
                    desc: 'Exchange & Outlook Graph API integration',
                    icon: Server,
                  },
                  {
                    id: 'imap',
                    name: 'Custom IMAP/SMTP',
                    desc: 'Connect any self-hosted or standard mail server',
                    icon: Globe,
                  },
                ].map((item) => {
                  const isConnected = connectedProviders.includes(item.id);
                  const IconComp = item.icon;
                  return (
                    <div
                      key={item.id}
                      onClick={() => toggleProvider(item.id)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '12px 14px',
                        background: '#000000',
                        border: `1px solid ${isConnected ? '#1D9BF0' : '#2F3336'}`,
                        borderRadius: '10px',
                        cursor: 'pointer',
                        transition: 'border-color 140ms ease',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <div
                          style={{
                            width: '32px',
                            height: '32px',
                            borderRadius: '8px',
                            background: '#16181C',
                            border: '1px solid #2F3336',
                            display: 'grid',
                            placeItems: 'center',
                            color: '#1D9BF0',
                          }}
                        >
                          <IconComp size={16} />
                        </div>
                        <div>
                          <div style={{ fontSize: '13.5px', fontWeight: 600, color: '#EFF3F4' }}>
                            {item.name}
                          </div>
                          <div style={{ fontSize: '11.5px', color: '#71767B' }}>{item.desc}</div>
                        </div>
                      </div>
                      <div
                        style={{
                          width: '18px',
                          height: '18px',
                          borderRadius: '4px',
                          border: `1px solid ${isConnected ? '#1D9BF0' : '#2F3336'}`,
                          background: isConnected ? '#1D9BF0' : 'transparent',
                          display: 'grid',
                          placeItems: 'center',
                        }}
                      >
                        {isConnected ? <Check size={12} color="#FFFFFF" /> : null}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => setScreen(7)}
                  style={{
                    width: '100%',
                    height: '42px',
                    borderRadius: '8px',
                    background: '#1D9BF0',
                    border: 'none',
                    color: '#FFFFFF',
                    fontWeight: 600,
                    fontSize: '14px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                  }}
                >
                  <span>Continue</span>
                  <ArrowRight size={16} />
                </button>

                <button
                  type="button"
                  onClick={() => setScreen(7)}
                  style={{
                    width: '100%',
                    height: '38px',
                    borderRadius: '8px',
                    background: 'transparent',
                    border: 'none',
                    color: '#71767B',
                    fontWeight: 500,
                    fontSize: '13px',
                    cursor: 'pointer',
                  }}
                >
                  Skip for now, use my @quantmail.in mailbox
                </button>
              </div>
            </div>
          ) : null}

          {/* ==============================================================
              SCREEN 7: Layout & Density Preferences
             ============================================================== */}
          {screen === 7 ? (
            <div>
              <div style={{ marginBottom: '18px' }}>
                <h2 style={{ fontSize: '20px', fontWeight: 700, color: '#EFF3F4', marginBottom: '6px' }}>
                  Layout & Density Preferences
                </h2>
                <p style={{ fontSize: '13px', color: '#71767B', lineHeight: '1.45' }}>
                  Choose your interface density and default color mode.
                </p>
              </div>

              {/* Density Selector */}
              <div style={{ marginBottom: '18px' }}>
                <span
                  style={{
                    display: 'block',
                    fontSize: '11px',
                    fontFamily: 'ui-monospace, monospace',
                    color: '#71767B',
                    textTransform: 'uppercase',
                    marginBottom: '8px',
                    letterSpacing: '0.04em',
                  }}
                >
                  Reading Pane Layout
                </span>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div
                    onClick={() => setDensity('comfortable')}
                    style={{
                      padding: '12px',
                      background: '#000000',
                      border: `1.5px solid ${density === 'comfortable' ? '#1D9BF0' : '#2F3336'}`,
                      borderRadius: '10px',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px' }}>
                      <Layers size={14} color={density === 'comfortable' ? '#1D9BF0' : '#71767B'} />
                      <span style={{ fontSize: '13px', fontWeight: 600, color: '#EFF3F4' }}>
                        Comfortable
                      </span>
                    </div>
                    {/* Mini wireframe */}
                    <div
                      style={{
                        height: '42px',
                        background: '#16181C',
                        borderRadius: '6px',
                        display: 'grid',
                        gridTemplateColumns: '16px 1fr 1.6fr',
                        gap: '2px',
                        padding: '3px',
                      }}
                    >
                      <div style={{ background: '#2F3336', borderRadius: '3px' }} />
                      <div style={{ background: '#2F3336', borderRadius: '3px' }} />
                      <div style={{ background: '#2F3336', borderRadius: '3px' }} />
                    </div>
                    <div style={{ fontSize: '11px', color: '#71767B', marginTop: '6px' }}>
                      3-Pane with reading split
                    </div>
                  </div>

                  <div
                    onClick={() => setDensity('compact')}
                    style={{
                      padding: '12px',
                      background: '#000000',
                      border: `1.5px solid ${density === 'compact' ? '#1D9BF0' : '#2F3336'}`,
                      borderRadius: '10px',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px' }}>
                      <Layers size={14} color={density === 'compact' ? '#1D9BF0' : '#71767B'} />
                      <span style={{ fontSize: '13px', fontWeight: 600, color: '#EFF3F4' }}>
                        Compact
                      </span>
                    </div>
                    {/* Mini wireframe */}
                    <div
                      style={{
                        height: '42px',
                        background: '#16181C',
                        borderRadius: '6px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '2px',
                        padding: '3px',
                      }}
                    >
                      <div style={{ height: '6px', background: '#2F3336', borderRadius: '2px' }} />
                      <div style={{ height: '6px', background: '#2F3336', borderRadius: '2px' }} />
                      <div style={{ height: '6px', background: '#2F3336', borderRadius: '2px' }} />
                      <div style={{ height: '6px', background: '#2F3336', borderRadius: '2px' }} />
                    </div>
                    <div style={{ fontSize: '11px', color: '#71767B', marginTop: '6px' }}>
                      Dense rows for power triage
                    </div>
                  </div>
                </div>
              </div>

              {/* Theme Selector */}
              <div style={{ marginBottom: '22px' }}>
                <span
                  style={{
                    display: 'block',
                    fontSize: '11px',
                    fontFamily: 'ui-monospace, monospace',
                    color: '#71767B',
                    textTransform: 'uppercase',
                    marginBottom: '8px',
                    letterSpacing: '0.04em',
                  }}
                >
                  Appearance Theme
                </span>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div
                    onClick={() => setTheme('dark')}
                    style={{
                      padding: '12px',
                      background: '#000000',
                      border: `1.5px solid ${theme === 'dark' ? '#1D9BF0' : '#2F3336'}`,
                      borderRadius: '10px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                    }}
                  >
                    <Moon size={16} color={theme === 'dark' ? '#1D9BF0' : '#71767B'} />
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: 600, color: '#EFF3F4' }}>
                        Obsidian Pure Dark
                      </div>
                      <div style={{ fontSize: '11px', color: '#71767B' }}>Deep #000000 palette</div>
                    </div>
                  </div>

                  <div
                    onClick={() => setTheme('light')}
                    style={{
                      padding: '12px',
                      background: '#000000',
                      border: `1.5px solid ${theme === 'light' ? '#1D9BF0' : '#2F3336'}`,
                      borderRadius: '10px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                    }}
                  >
                    <Sun size={16} color={theme === 'light' ? '#1D9BF0' : '#71767B'} />
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: 600, color: '#EFF3F4' }}>
                        Daylight Light
                      </div>
                      <div style={{ fontSize: '11px', color: '#71767B' }}>Crisp high-contrast</div>
                    </div>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setScreen(8)}
                style={{
                  width: '100%',
                  height: '42px',
                  borderRadius: '8px',
                  background: '#1D9BF0',
                  border: 'none',
                  color: '#FFFFFF',
                  fontWeight: 600,
                  fontSize: '14px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                }}
              >
                <span>Continue</span>
                <ArrowRight size={16} />
              </button>
            </div>
          ) : null}

          {/* ==============================================================
              SCREEN 8: Quanty AI Superpowers
             ============================================================== */}
          {screen === 8 ? (
            <div>
              <div style={{ marginBottom: '18px' }}>
                <h2 style={{ fontSize: '20px', fontWeight: 700, color: '#EFF3F4', marginBottom: '6px' }}>
                  Quanty AI Superpowers
                </h2>
                <p style={{ fontSize: '13px', color: '#71767B', lineHeight: '1.45' }}>
                  Autonomous sovereign intelligence running directly on your email streams.
                </p>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '22px' }}>
                {[
                  {
                    key: 'autoCategorization' as const,
                    title: 'Auto-categorization',
                    desc: 'Primary, Social, Updates, and Promotions classified locally.',
                    icon: Mail,
                  },
                  {
                    key: 'smartReplyPills' as const,
                    title: '1-Tap Smart Reply pills',
                    desc: 'Context-aware response suggestions generated in real-time.',
                    icon: Sparkles,
                  },
                  {
                    key: 'trackerShield' as const,
                    title: '1x1 Pixel Tracker Shield',
                    desc: 'Blocks spy pixels, remote beacons, and tracking telemetry.',
                    icon: Shield,
                  },
                ].map((feature) => {
                  const active = aiSuperpowers[feature.key];
                  const IconComp = feature.icon;
                  return (
                    <div
                      key={feature.key}
                      onClick={() =>
                        setAiSuperpowers((prev) => ({ ...prev, [feature.key]: !prev[feature.key] }))
                      }
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '12px 14px',
                        background: '#000000',
                        border: `1px solid ${active ? '#1D9BF0' : '#2F3336'}`,
                        borderRadius: '10px',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <div
                          style={{
                            width: '32px',
                            height: '32px',
                            borderRadius: '8px',
                            background: '#16181C',
                            border: '1px solid #2F3336',
                            display: 'grid',
                            placeItems: 'center',
                            color: '#1D9BF0',
                          }}
                        >
                          <IconComp size={16} />
                        </div>
                        <div>
                          <div style={{ fontSize: '13.5px', fontWeight: 600, color: '#EFF3F4' }}>
                            {feature.title}
                          </div>
                          <div style={{ fontSize: '11.5px', color: '#71767B' }}>{feature.desc}</div>
                        </div>
                      </div>
                      <div
                        style={{
                          width: '18px',
                          height: '18px',
                          borderRadius: '4px',
                          border: `1px solid ${active ? '#1D9BF0' : '#2F3336'}`,
                          background: active ? '#1D9BF0' : 'transparent',
                          display: 'grid',
                          placeItems: 'center',
                        }}
                      >
                        {active ? <Check size={12} color="#FFFFFF" /> : null}
                      </div>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setScreen(9)}
                style={{
                  width: '100%',
                  height: '42px',
                  borderRadius: '8px',
                  background: '#1D9BF0',
                  border: 'none',
                  color: '#FFFFFF',
                  fontWeight: 600,
                  fontSize: '14px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                }}
              >
                <span>Enable AI Superpowers</span>
                <Sparkles size={16} />
              </button>
            </div>
          ) : null}

          {/* ==============================================================
              SCREEN 9: Ready / Value Props Summary
             ============================================================== */}
          {screen === 9 ? (
            <div style={{ textAlign: 'center' }}>
              <div
                style={{
                  width: '56px',
                  height: '56px',
                  borderRadius: '16px',
                  background: 'linear-gradient(135deg, #10B981 0%, #059669 100%)',
                  display: 'grid',
                  placeItems: 'center',
                  margin: '0 auto 16px auto',
                  boxShadow: '0 8px 24px rgba(16, 185, 129, 0.3)',
                }}
              >
                <Check size={28} color="#FFFFFF" />
              </div>

              <h2
                style={{
                  fontSize: '22px',
                  fontWeight: 700,
                  color: '#EFF3F4',
                  marginBottom: '6px',
                }}
              >
                You are all set, {displayName || 'User'}!
              </h2>
              <p
                style={{
                  fontSize: '13.5px',
                  color: '#71767B',
                  lineHeight: '1.45',
                  marginBottom: '22px',
                }}
              >
                Your sovereign email{' '}
                <span
                  style={{
                    color: '#1D9BF0',
                    fontWeight: 600,
                    fontFamily: 'ui-monospace, monospace',
                  }}
                >
                  {handle || 'handle'}@quantmail.in
                </span>{' '}
                is ready.
              </p>

              <div
                style={{
                  background: '#000000',
                  border: '1px solid #2F3336',
                  borderRadius: '12px',
                  padding: '16px',
                  textAlign: 'left',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                  marginBottom: '24px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '12.5px', color: '#71767B' }}>Sovereign Mailbox</span>
                  <span
                    style={{
                      fontSize: '12.5px',
                      color: '#EFF3F4',
                      fontWeight: 600,
                      fontFamily: 'ui-monospace, monospace',
                    }}
                  >
                    {handle}@quantmail.in
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '12.5px', color: '#71767B' }}>Encryption Standard</span>
                  <span style={{ fontSize: '12.5px', color: '#10B981', fontWeight: 600 }}>
                    AES-256-GCM Vault
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '12.5px', color: '#71767B' }}>Quanty Intelligence</span>
                  <span style={{ fontSize: '12.5px', color: '#1D9BF0', fontWeight: 600 }}>
                    Active (Shield + Superpowers)
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '12.5px', color: '#71767B' }}>Interface Density</span>
                  <span style={{ fontSize: '12.5px', color: '#EFF3F4', fontWeight: 500 }}>
                    {density === 'comfortable' ? 'Comfortable (3-Pane)' : 'Compact'}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleOpenMailbox}
                style={{
                  width: '100%',
                  height: '44px',
                  borderRadius: '9px',
                  background: '#1D9BF0',
                  border: 'none',
                  color: '#FFFFFF',
                  fontWeight: 600,
                  fontSize: '14.5px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                }}
              >
                <span>Open My Mailbox</span>
                <ArrowRight size={17} />
              </button>
            </div>
          ) : null}

          {/* ==============================================================
              SCREEN 10: Sign In Mode (for existing users)
             ============================================================== */}
          {screen === 10 ? (
            <div>
              <div style={{ marginBottom: '20px' }}>
                <h2 style={{ fontSize: '20px', fontWeight: 700, color: '#EFF3F4', marginBottom: '6px' }}>
                  Welcome back
                </h2>
                <p style={{ fontSize: '13px', color: '#71767B', lineHeight: '1.45' }}>
                  Sign in to your sovereign QuantMail vault.
                </p>
              </div>

              <form onSubmit={handleLoginSubmit}>
                <div style={{ marginBottom: '14px' }}>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '11px',
                      fontFamily: 'ui-monospace, monospace',
                      color: '#71767B',
                      textTransform: 'uppercase',
                      marginBottom: '6px',
                      letterSpacing: '0.04em',
                    }}
                  >
                    Email or @handle
                  </label>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      background: '#000000',
                      border: '1px solid #2F3336',
                      borderRadius: '8px',
                      padding: '0 12px',
                    }}
                  >
                    <Mail size={16} color="#71767B" />
                    <input
                      type="text"
                      value={loginIdentifier}
                      onChange={(e) => setLoginIdentifier(e.target.value)}
                      placeholder="you@quantmail.in or handle"
                      autoFocus
                      required
                      style={{
                        flex: 1,
                        background: 'transparent',
                        border: 'none',
                        color: '#EFF3F4',
                        padding: '10px 8px',
                        fontSize: '13.5px',
                        outline: 'none',
                      }}
                    />
                  </div>
                </div>

                <div style={{ marginBottom: '20px' }}>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '11px',
                      fontFamily: 'ui-monospace, monospace',
                      color: '#71767B',
                      textTransform: 'uppercase',
                      marginBottom: '6px',
                      letterSpacing: '0.04em',
                    }}
                  >
                    Password
                  </label>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      background: '#000000',
                      border: '1px solid #2F3336',
                      borderRadius: '8px',
                      padding: '0 12px',
                    }}
                  >
                    <Lock size={16} color="#71767B" />
                    <input
                      type={showLoginPassword ? 'text' : 'password'}
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Your master password"
                      required
                      style={{
                        flex: 1,
                        background: 'transparent',
                        border: 'none',
                        color: '#EFF3F4',
                        padding: '10px 8px',
                        fontSize: '13.5px',
                        outline: 'none',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword((prev) => !prev)}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: '#71767B',
                        cursor: 'pointer',
                        padding: '4px',
                      }}
                    >
                      {showLoginPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading || !loginIdentifier.trim() || !loginPassword}
                  style={{
                    width: '100%',
                    height: '42px',
                    borderRadius: '8px',
                    background: '#1D9BF0',
                    border: 'none',
                    color: '#FFFFFF',
                    fontWeight: 600,
                    fontSize: '14px',
                    cursor:
                      loading || !loginIdentifier.trim() || !loginPassword
                        ? 'not-allowed'
                        : 'pointer',
                    opacity:
                      loading || !loginIdentifier.trim() || !loginPassword ? 0.6 : 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    marginBottom: '14px',
                  }}
                >
                  {loading ? <Loader2 size={16} className="animate-spin" /> : null}
                  <span>Sign in</span>
                  {!loading ? <ArrowRight size={16} /> : null}
                </button>

                <div style={{ textAlign: 'center' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMessage(null);
                      setScreen(2);
                    }}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: '#1D9BF0',
                      fontSize: '13px',
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    Do not have an account? Create one
                  </button>
                </div>
              </form>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
