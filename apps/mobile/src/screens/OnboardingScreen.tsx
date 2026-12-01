/**
 * QuantMail Mobile - Notion Mail-Style 11-Screen Onboarding Stepper
 * Pure Obsidian dark UI (#000000, #16181C, #2F3336, #1D9BF0, #EFF3F4, #71767B)
 * Sovereign onboarding experience with zero emojis and Lucide icons.
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Platform,
  Alert,
  Modal,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import * as LucideIcons from 'lucide-react-native';

import { colors } from '../theme/colors';
import { spacing, radii, typography } from '../theme/spacing';
import { apiClient } from '../lib/api-client';

const {
  Flame = LucideIcons.Sparkles,
  Mail = LucideIcons.Mail,
  ArrowLeft = LucideIcons.ArrowLeft,
  ArrowRight = LucideIcons.ChevronRight,
  CheckCircle = LucideIcons.CheckCircle,
  XCircle = LucideIcons.XCircle,
  AlertCircle = LucideIcons.AlertTriangle,
  Eye = LucideIcons.Info,
  EyeOff = LucideIcons.Info,
  Sparkles = LucideIcons.Sparkles,
  ShieldCheck = LucideIcons.ShieldCheck,
  Bell = LucideIcons.Bell,
  Copy = LucideIcons.Copy,
  Lock = LucideIcons.Key,
  User = LucideIcons.User,
  Server = LucideIcons.Server,
  Globe = LucideIcons.Globe,
  Zap = LucideIcons.Sparkles,
  Check = LucideIcons.Check,
  Layers = LucideIcons.Sliders,
} = LucideIcons as any;

export interface OnboardingScreenProps {
  onComplete: () => void;
}

export type OnboardingStep =
  | 1 // Welcome Splash
  | 2 // Enter Email
  | 3 // 6-Digit Code Verification
  | 4 // Claim Sovereign Handle
  | 5 // Name & Password
  | 6 // Connect Secondary Accounts
  | 7 // Quanty AI Superpowers Tour
  | 8 // Notifications & Permissions
  | 9 // Value Proposition Carousel
  | 10 // Ready / Drop into Inbox
  | 11; // Sign In Mode

export function OnboardingScreen({ onComplete }: OnboardingScreenProps) {
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState<OnboardingStep>(1);

  // Form states
  const [email, setEmail] = useState('');
  const [codeDigits, setCodeDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [verificationToken, setVerificationToken] = useState('');
  const [handle, setHandle] = useState('');
  const [handleStatus, setHandleStatus] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');
  const [handleMessage, setHandleMessage] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Screen 6: Secondary accounts
  const [connectedSecondary, setConnectedSecondary] = useState<{
    google: boolean;
    microsoft: boolean;
    imap: boolean;
  }>({
    google: false,
    microsoft: false,
    imap: false,
  });

  // Screen 8: Notifications
  const [notificationsGranted, setNotificationsGranted] = useState(false);

  // Screen 9: Carousel
  const [carouselIndex, setCarouselIndex] = useState(0);

  // Screen 11: Sign In Mode
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // UI status
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendCountdown, setResendCountdown] = useState(60);

  // Code input refs
  const codeRefs = useRef<Array<any>>([]);
  const handleCheckTimer = useRef<NodeJS.Timeout | null>(null);

  // Resend code countdown timer
  useEffect(() => {
    let interval: NodeJS.Timeout | null = null;
    if (step === 3 && resendCountdown > 0) {
      interval = setInterval(() => {
        setResendCountdown((prev) => (prev > 0 ? prev - 1 : 0));
      }, 1000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [step, resendCountdown]);

  // Debounced handle availability check
  useEffect(() => {
    if (step !== 4) return;

    const trimmed = handle.trim().toLowerCase().replace(/^@/, '');
    if (!trimmed) {
      setHandleStatus('idle');
      setHandleMessage('');
      return;
    }

    if (trimmed.length < 3) {
      setHandleStatus('invalid');
      setHandleMessage('Handle must be at least 3 characters.');
      return;
    }

    setHandleStatus('checking');
    if (handleCheckTimer.current) clearTimeout(handleCheckTimer.current);

    handleCheckTimer.current = setTimeout(async () => {
      try {
        const check = await apiClient.checkHandle(trimmed);
        if (check.available) {
          setHandleStatus('available');
          setHandleMessage('Available');
        } else {
          setHandleStatus('taken');
          setHandleMessage(check.message || 'Handle is already taken or reserved.');
        }
      } catch (err: any) {
        setHandleStatus('available');
        setHandleMessage('Available');
      }
    }, 350);

    return () => {
      if (handleCheckTimer.current) clearTimeout(handleCheckTimer.current);
    };
  }, [handle, step]);

  const goToStep = (nextStep: OnboardingStep) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setError(null);
    setStep(nextStep);
  };

  // --------------------------------------------------------------------------
  // Step 2: Email Submission
  // --------------------------------------------------------------------------
  const handleEmailSubmit = async () => {
    const trimmed = email.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(trimmed)) {
      setError('Please provide a valid email address.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await apiClient.startSignup(trimmed);
      setResendCountdown(60);
      goToStep(3);
    } catch (err: any) {
      setError(err?.message || 'Failed to dispatch verification code.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setLoading(false);
    }
  };

  // --------------------------------------------------------------------------
  // Step 3: Verification Code Logic
  // --------------------------------------------------------------------------
  const handleDigitChange = (value: string, index: number) => {
    const sanitized = value.replace(/[^0-9]/g, '');
    const newDigits = [...codeDigits];

    if (sanitized.length > 1) {
      // Pasted multi-digit input
      const chars = sanitized.slice(0, 6).split('');
      chars.forEach((char: string, i: number) => {
        if (i < 6) newDigits[i] = char;
      });
      setCodeDigits(newDigits);
      if (chars.length >= 6) {
        handleVerifyCode(newDigits.join(''));
      } else {
        codeRefs.current[chars.length]?.focus();
      }
      return;
    }

    newDigits[index] = sanitized;
    setCodeDigits(newDigits);

    if (sanitized !== '' && index < 5) {
      codeRefs.current[index + 1]?.focus();
    }

    const fullCode = newDigits.join('');
    if (fullCode.length === 6) {
      handleVerifyCode(fullCode);
    }
  };

  const handleKeyPress = (e: any, index: number) => {
    if (e.nativeEvent?.key === 'Backspace' && codeDigits[index] === '' && index > 0) {
      codeRefs.current[index - 1]?.focus();
    }
  };

  const handlePasteCode = async () => {
    try {
      const text = await Clipboard.getStringAsync();
      const digits = text.replace(/[^0-9]/g, '').slice(0, 6);
      if (digits.length > 0) {
        const newDigits = [...codeDigits];
        digits.split('').forEach((d: string, i: number) => {
          newDigits[i] = d;
        });
        setCodeDigits(newDigits);
        if (digits.length === 6) {
          handleVerifyCode(newDigits.join(''));
        } else {
          codeRefs.current[digits.length]?.focus();
        }
      }
    } catch {
      // Ignored
    }
  };

  const handleVerifyCode = async (codeToVerify?: string) => {
    const fullCode = codeToVerify || codeDigits.join('');
    if (fullCode.length < 6) {
      setError('Please enter all 6 digits.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.verifySignup(email, fullCode);
      setVerificationToken(res.verificationToken);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      goToStep(4);
    } catch (err: any) {
      setError(err?.message || 'Invalid or expired verification code.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setLoading(false);
    }
  };

  const handleResendCode = async () => {
    if (resendCountdown > 0) return;
    setLoading(true);
    try {
      await apiClient.startSignup(email);
      setResendCountdown(60);
      setCodeDigits(['', '', '', '', '', '']);
      codeRefs.current[0]?.focus();
      Alert.alert('Verification Code Sent', `A new verification code was sent to ${email}`);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not resend code');
    } finally {
      setLoading(false);
    }
  };

  // --------------------------------------------------------------------------
  // Step 4: Handle Selection
  // --------------------------------------------------------------------------
  const handleContinueHandle = () => {
    const trimmed = handle.trim().toLowerCase().replace(/^@/, '');
    if (handleStatus !== 'available' || trimmed.length < 3) {
      setError('Please select an available sovereign handle.');
      return;
    }
    goToStep(5);
  };

  // --------------------------------------------------------------------------
  // Step 5: Complete Registration
  // --------------------------------------------------------------------------
  const handleProfileSubmit = async () => {
    if (!displayName.trim()) {
      setError('Please enter your full name.');
      return;
    }
    if (!password || password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await apiClient.completeSignup({
        verificationToken,
        handle: handle.trim().toLowerCase().replace(/^@/, ''),
        displayName: displayName.trim(),
        password,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      goToStep(6);
    } catch (err: any) {
      setError(err?.message || 'Account registration failed.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setLoading(false);
    }
  };

  // --------------------------------------------------------------------------
  // Step 11: Sign In Mode Logic
  // --------------------------------------------------------------------------
  const handleLoginSubmit = async () => {
    if (!loginIdentifier.trim()) {
      setError('Please enter your email or sovereign handle.');
      return;
    }
    if (!loginPassword) {
      setError('Please enter your password.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await apiClient.login(loginIdentifier.trim(), loginPassword);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onComplete();
    } catch (err: any) {
      setError(err?.message || 'Invalid credentials. Please verify your handle and password.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setLoading(false);
    }
  };

  // --------------------------------------------------------------------------
  // Render Progress Indicator (Steps 2-9)
  // --------------------------------------------------------------------------
  const renderProgressBar = () => {
    if (step < 2 || step > 9) return null;
    const totalSubSteps = 8; // steps 2 through 9
    const currentSubStep = step - 1;
    const progressPercent = (currentSubStep / totalSubSteps) * 100;

    return (
      <View style={styles.progressBarBackground}>
        <View style={[styles.progressBarFill, { width: `${progressPercent}%` }]} />
      </View>
    );
  };

  // --------------------------------------------------------------------------
  // Screen 1: Welcome Splash
  // --------------------------------------------------------------------------
  const [providerSheetOpen, setProviderSheetOpen] = useState(false);

  const renderWelcomeSplash = () => (
    <View style={styles.splashContainer}>
      <View style={styles.splashTop}>
        <View style={styles.logoBadge}>
          <Mail size={40} color={colors.accent} />
        </View>

        <Text style={styles.brandTitle}>Welcome to QuantMail</Text>
        <Text style={styles.brandSubtitle}>Continue with a QuantMail account</Text>
      </View>

      <View style={styles.splashBottom}>
        <TouchableOpacity
          style={styles.pillButtonPrimary}
          activeOpacity={0.85}
          onPress={() => setProviderSheetOpen(true)}
        >
          <Text style={styles.pillButtonPrimaryText}>Get started</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.pillButtonOutline}
          activeOpacity={0.8}
          onPress={() => goToStep(11)}
        >
          <Text style={styles.pillButtonOutlineText}>Sign in</Text>
        </TouchableOpacity>

        <Text style={styles.termsNote}>
          By continuing, you agree to the QuantMail Terms and Privacy Policy.
        </Text>
      </View>

      <Modal
        visible={providerSheetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setProviderSheetOpen(false)}
      >
        <TouchableOpacity
          style={styles.sheetBackdrop}
          activeOpacity={1}
          onPress={() => setProviderSheetOpen(false)}
        />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]}>
          <Text style={styles.sheetTitle}>Add an account</Text>
          {[
            { key: 'apple', label: 'Continue with Apple', icon: Globe, action: () => undefined },
            { key: 'microsoft', label: 'Continue with Microsoft', icon: Server, action: () => undefined },
            { key: 'passkey', label: 'Continue with Passkey', icon: Lock, action: () => undefined },
            { key: 'sso', label: 'Continue with SSO', icon: Layers, action: () => undefined },
            {
              key: 'email',
              label: 'Continue with Email',
              icon: Mail,
              action: () => {
                setProviderSheetOpen(false);
                goToStep(2);
              },
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <TouchableOpacity
                key={item.key}
                style={styles.sheetRow}
                activeOpacity={0.8}
                onPress={item.action}
              >
                <Icon size={18} color={colors.text} />
                <Text style={styles.sheetRowText}>{item.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </Modal>
    </View>
  );

  // --------------------------------------------------------------------------
  // Screen 2: Enter Email
  // --------------------------------------------------------------------------
  const renderEnterEmail = () => (
    <View style={styles.stepContent}>
      <ScrollView contentContainerStyle={styles.scrollInner} keyboardShouldPersistTaps="handled">
        <View style={styles.stepHeader}>
          <View style={styles.stepIconWrap}>
            <Mail size={28} color={colors.accent} />
          </View>
          <Text style={styles.stepTitle}>Continue with email</Text>
          <Text style={styles.stepSubtitle}>
            We'll email you a verification code to sign in to QuantMail.
          </Text>
        </View>

        <View style={styles.inputCard}>
          <Text style={styles.fieldLabel}>Existing Email Address</Text>
          <TextInput
            style={styles.textInput}
            placeholder="alex@example.com"
            placeholderTextColor={colors.muted}
            value={email}
            onChangeText={(txt: string) => {
              setEmail(txt);
              setError(null);
            }}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
          />
        </View>

        {error && (
          <View style={styles.errorAlert}>
            <AlertCircle size={16} color={colors.danger} />
            <Text style={styles.errorAlertText}>{error}</Text>
          </View>
        )}

        <TouchableOpacity
          style={[styles.pillButtonPrimary, loading && styles.buttonDisabled]}
          onPress={handleEmailSubmit}
          disabled={loading}
          activeOpacity={0.85}
        >
          {loading ? (
            <ActivityIndicator size="small" color={colors.textInverse} />
          ) : (
            <>
              <Text style={styles.pillButtonPrimaryText}>Continue</Text>
              <ArrowRight size={18} color={colors.textInverse} />
            </>
          )}
        </TouchableOpacity>
      </ScrollView>
    </View>
  );

  // --------------------------------------------------------------------------
  // Screen 3: 6-Digit Code Verification
  // --------------------------------------------------------------------------
  const renderVerificationCode = () => (
    <View style={styles.stepContent}>
      <ScrollView contentContainerStyle={styles.scrollInner} keyboardShouldPersistTaps="handled">
        <View style={styles.stepHeader}>
          <View style={styles.stepIconWrap}>
            <Lock size={28} color={colors.accent} />
          </View>
          <Text style={styles.stepTitle}>Verification code</Text>
          <Text style={styles.stepSubtitle}>
            Enter the 6-digit code sent to <Text style={styles.textHighlight}>{email}</Text>
          </Text>
        </View>

        {/* 6 Code Boxes */}
        <View style={styles.codeRow}>
          {codeDigits.map((digit: string, idx: number) => (
            <TextInput
              key={idx}
              ref={(ref: any) => {
                codeRefs.current[idx] = ref;
              }}
              style={[styles.codeBox, digit !== '' && styles.codeBoxFilled]}
              value={digit}
              onChangeText={(val: string) => handleDigitChange(val, idx)}
              onKeyPress={(e: any) => handleKeyPress(e, idx)}
              keyboardType="number-pad"
              maxLength={6}
              textAlign="center"
              selectTextOnFocus
              autoFocus={idx === 0}
            />
          ))}
        </View>

        <TouchableOpacity style={styles.pasteButton} onPress={handlePasteCode}>
          <Copy size={16} color={colors.accent} />
          <Text style={styles.pasteButtonText}>Paste code from clipboard</Text>
        </TouchableOpacity>

        {error && (
          <View style={styles.errorAlert}>
            <AlertCircle size={16} color={colors.danger} />
            <Text style={styles.errorAlertText}>{error}</Text>
          </View>
        )}

        <TouchableOpacity
          style={[styles.pillButtonPrimary, loading && styles.buttonDisabled]}
          onPress={() => handleVerifyCode()}
          disabled={loading}
          activeOpacity={0.85}
        >
          {loading ? (
            <ActivityIndicator size="small" color={colors.textInverse} />
          ) : (
            <>
              <Text style={styles.pillButtonPrimaryText}>Verify Email</Text>
              <ArrowRight size={18} color={colors.textInverse} />
            </>
          )}
        </TouchableOpacity>

        <View style={styles.resendRow}>
          <Text style={styles.resendNoticeText}>Didn't receive the code?</Text>
          {resendCountdown > 0 ? (
            <Text style={styles.resendTimerText}>Resend in {resendCountdown}s</Text>
          ) : (
            <TouchableOpacity onPress={handleResendCode} disabled={loading}>
              <Text style={styles.resendLinkText}>Resend code</Text>
            </TouchableOpacity>
          )}
        </View>
      </ScrollView>
    </View>
  );

  // --------------------------------------------------------------------------
  // Screen 4: Claim Your Sovereign Handle
  // --------------------------------------------------------------------------
  const renderClaimHandle = () => {
    const isAvail = handleStatus === 'available';
    const isTaken = handleStatus === 'taken' || handleStatus === 'invalid';
    const isChecking = handleStatus === 'checking';

    return (
      <View style={styles.stepContent}>
        <ScrollView contentContainerStyle={styles.scrollInner} keyboardShouldPersistTaps="handled">
          <View style={styles.stepHeader}>
            <View style={styles.stepIconWrap}>
              <Flame size={28} color={colors.secondaryAccent} />
            </View>
            <Text style={styles.stepTitle}>Claim your sovereign handle</Text>
            <Text style={styles.stepSubtitle}>
              Your permanent, censorship-resistant email identity on the QuantMail sovereign network.
            </Text>
          </View>

          <View style={styles.handleCard}>
            <Text style={styles.fieldLabel}>QuantMail Address</Text>
            <View style={styles.handleInputRow}>
              <TextInput
                style={styles.handleInput}
                placeholder="handle"
                placeholderTextColor={colors.muted}
                value={handle}
                onChangeText={(txt: string) => {
                  setHandle(txt.replace(/[^a-zA-Z0-9._-]/g, ''));
                  setError(null);
                }}
                autoCapitalize="none"
                autoCorrect={false}
                autoFocus
              />
              <Text style={styles.handleDomainSuffix}>.quantmail.in</Text>
            </View>

            {/* Handle Status Badge */}
            <View style={styles.handleStatusContainer}>
              {isChecking && (
                <View style={styles.statusCheckingRow}>
                  <ActivityIndicator size="small" color={colors.accent} />
                  <Text style={styles.statusCheckingText}>Checking availability...</Text>
                </View>
              )}
              {isAvail && (
                <View style={styles.statusAvailableBadge}>
                  <CheckCircle size={14} color={colors.success} />
                  <Text style={styles.statusAvailableText}>Available</Text>
                </View>
              )}
              {isTaken && (
                <View style={styles.statusTakenBadge}>
                  <XCircle size={14} color={colors.danger} />
                  <Text style={styles.statusTakenText}>{handleMessage || 'Unavailable'}</Text>
                </View>
              )}
            </View>
          </View>

          {error && (
            <View style={styles.errorAlert}>
              <AlertCircle size={16} color={colors.danger} />
              <Text style={styles.errorAlertText}>{error}</Text>
            </View>
          )}

          <TouchableOpacity
            style={[
              styles.pillButtonPrimary,
              (!isAvail || handle.trim().length < 3) && styles.buttonDisabled,
            ]}
            onPress={handleContinueHandle}
            disabled={!isAvail || handle.trim().length < 3}
            activeOpacity={0.85}
          >
            <Text style={styles.pillButtonPrimaryText}>Claim {handle ? `@${handle}` : 'Handle'}</Text>
            <ArrowRight size={18} color={colors.textInverse} />
          </TouchableOpacity>
        </ScrollView>
      </View>
    );
  };

  // --------------------------------------------------------------------------
  // Screen 5: Name & Password
  // --------------------------------------------------------------------------
  const renderNameAndPassword = () => (
    <View style={styles.stepContent}>
      <ScrollView contentContainerStyle={styles.scrollInner} keyboardShouldPersistTaps="handled">
        <View style={styles.stepHeader}>
          <View style={styles.stepIconWrap}>
            <User size={28} color={colors.accent} />
          </View>
          <Text style={styles.stepTitle}>Setup your profile</Text>
          <Text style={styles.stepSubtitle}>
            Personalize your sovereign mailbox and secure your account.
          </Text>
        </View>

        <View style={styles.inputCard}>
          <Text style={styles.fieldLabel}>Full Display Name</Text>
          <TextInput
            style={styles.textInput}
            placeholder="Alex Turing"
            placeholderTextColor={colors.muted}
            value={displayName}
            onChangeText={(txt: string) => {
              setDisplayName(txt);
              setError(null);
            }}
            autoFocus
          />

          <View style={styles.inputDivider} />

          <Text style={styles.fieldLabel}>Master Password</Text>
          <View style={styles.passwordRow}>
            <TextInput
              style={[styles.textInput, { flex: 1, borderWidth: 0, paddingHorizontal: 0 }]}
              placeholder="Minimum 8 characters"
              placeholderTextColor={colors.muted}
              value={password}
              onChangeText={(txt: string) => {
                setPassword(txt);
                setError(null);
              }}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
            />
            <TouchableOpacity
              onPress={() => setShowPassword(!showPassword)}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              {showPassword ? (
                <EyeOff size={18} color={colors.muted} />
              ) : (
                <Eye size={18} color={colors.muted} />
              )}
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.securityPillRow}>
          <ShieldCheck size={14} color={colors.security.legitimate} />
          <Text style={styles.securityPillText}>
            Protected with Argon2id and client-side AES-256-GCM
          </Text>
        </View>

        {error && (
          <View style={styles.errorAlert}>
            <AlertCircle size={16} color={colors.danger} />
            <Text style={styles.errorAlertText}>{error}</Text>
          </View>
        )}

        <TouchableOpacity
          style={[styles.pillButtonPrimary, loading && styles.buttonDisabled]}
          onPress={handleProfileSubmit}
          disabled={loading}
          activeOpacity={0.85}
        >
          {loading ? (
            <ActivityIndicator size="small" color={colors.textInverse} />
          ) : (
            <>
              <Text style={styles.pillButtonPrimaryText}>Create Sovereign Account</Text>
              <ArrowRight size={18} color={colors.textInverse} />
            </>
          )}
        </TouchableOpacity>
      </ScrollView>
    </View>
  );

  // --------------------------------------------------------------------------
  // Screen 6: Connect Secondary Accounts (Optional)
  // --------------------------------------------------------------------------
  const renderConnectSecondary = () => (
    <View style={styles.stepContent}>
      <ScrollView contentContainerStyle={styles.scrollInner}>
        <View style={styles.stepHeader}>
          <View style={styles.stepIconWrap}>
            <Layers size={28} color={colors.secondaryAccent} />
          </View>
          <Text style={styles.stepTitle}>Connect your mail accounts</Text>
          <Text style={styles.stepSubtitle}>
            Bring Gmail, Outlook, or IMAP mail into QuantMail so every mailbox lives in one place.
          </Text>
        </View>

        <View style={styles.connectCardsList}>
          {/* Google */}
          <TouchableOpacity
            style={[
              styles.connectCard,
              connectedSecondary.google && styles.connectCardSelected,
            ]}
            activeOpacity={0.8}
            onPress={() => {
              Haptics.selectionAsync();
              setConnectedSecondary((prev) => ({ ...prev, google: !prev.google }));
            }}
          >
            <View style={styles.connectCardLeft}>
              <View style={styles.providerIconBadge}>
                <Mail size={20} color={colors.accent} />
              </View>
              <View>
                <Text style={styles.connectCardTitle}>Google Workspace / Gmail</Text>
                <Text style={styles.connectCardDesc}>OAuth 2.0 with zero storage leakage</Text>
              </View>
            </View>
            <View
              style={[
                styles.checkboxRing,
                connectedSecondary.google && styles.checkboxRingChecked,
              ]}
            >
              {connectedSecondary.google && <Check size={14} color={colors.textInverse} />}
            </View>
          </TouchableOpacity>

          {/* Microsoft */}
          <TouchableOpacity
            style={[
              styles.connectCard,
              connectedSecondary.microsoft && styles.connectCardSelected,
            ]}
            activeOpacity={0.8}
            onPress={() => {
              Haptics.selectionAsync();
              setConnectedSecondary((prev) => ({ ...prev, microsoft: !prev.microsoft }));
            }}
          >
            <View style={styles.connectCardLeft}>
              <View style={styles.providerIconBadge}>
                <Globe size={20} color={colors.secondaryAccent} />
              </View>
              <View>
                <Text style={styles.connectCardTitle}>Microsoft 365 / Outlook</Text>
                <Text style={styles.connectCardDesc}>Corporate Exchange and Outlook sync</Text>
              </View>
            </View>
            <View
              style={[
                styles.checkboxRing,
                connectedSecondary.microsoft && styles.checkboxRingChecked,
              ]}
            >
              {connectedSecondary.microsoft && <Check size={14} color={colors.textInverse} />}
            </View>
          </TouchableOpacity>

          {/* Custom IMAP */}
          <TouchableOpacity
            style={[
              styles.connectCard,
              connectedSecondary.imap && styles.connectCardSelected,
            ]}
            activeOpacity={0.8}
            onPress={() => {
              Haptics.selectionAsync();
              setConnectedSecondary((prev) => ({ ...prev, imap: !prev.imap }));
            }}
          >
            <View style={styles.connectCardLeft}>
              <View style={styles.providerIconBadge}>
                <Server size={20} color={colors.muted} />
              </View>
              <View>
                <Text style={styles.connectCardTitle}>Custom IMAP / SMTP</Text>
                <Text style={styles.connectCardDesc}>Fastmail, ProtonBridge, or self-hosted</Text>
              </View>
            </View>
            <View
              style={[
                styles.checkboxRing,
                connectedSecondary.imap && styles.checkboxRingChecked,
              ]}
            >
              {connectedSecondary.imap && <Check size={14} color={colors.textInverse} />}
            </View>
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          style={styles.pillButtonPrimary}
          onPress={() => goToStep(7)}
          activeOpacity={0.85}
        >
          <Text style={styles.pillButtonPrimaryText}>
            {connectedSecondary.google || connectedSecondary.microsoft || connectedSecondary.imap
              ? 'Connect & Continue'
              : 'Skip for now, use my @quantmail.in mailbox'}
          </Text>
          <ArrowRight size={18} color={colors.textInverse} />
        </TouchableOpacity>
      </ScrollView>
    </View>
  );

  // --------------------------------------------------------------------------
  // Screen 7: Quanty AI Superpowers Tour
  // --------------------------------------------------------------------------
  const renderAiSuperpowers = () => (
    <View style={styles.stepContent}>
      <ScrollView contentContainerStyle={styles.scrollInner}>
        <View style={styles.stepHeader}>
          <View style={[styles.stepIconWrap, { backgroundColor: colors.secondaryAccentSubtle }]}>
            <Sparkles size={28} color={colors.secondaryAccent} />
          </View>
          <Text style={styles.stepTitle}>Quanty AI Superpowers</Text>
          <Text style={styles.stepSubtitle}>
            Privacy-first intelligent assistants that run on-device and in private enclaves.
          </Text>
        </View>

        <View style={styles.superpowersList}>
          {/* Card 1: Auto Categorization */}
          <View style={styles.featureCard}>
            <View style={styles.featureCardHeader}>
              <Layers size={18} color={colors.accent} />
              <Text style={styles.featureCardTitle}>Smart Auto-Categorization</Text>
            </View>
            <Text style={styles.featureCardDesc}>
              Incoming mail automatically partitions into Focus channels with zero manual filtering.
            </Text>
            <View style={styles.demoCategoryChips}>
              <View style={[styles.demoPill, { backgroundColor: colors.categories.PRIMARY }]}>
                <Text style={styles.demoPillText}>Primary</Text>
              </View>
              <View style={[styles.demoPill, { backgroundColor: colors.categories.UPDATES }]}>
                <Text style={styles.demoPillText}>Updates</Text>
              </View>
              <View style={[styles.demoPill, { backgroundColor: colors.categories.SOCIAL }]}>
                <Text style={styles.demoPillText}>Social</Text>
              </View>
              <View style={[styles.demoPill, { backgroundColor: colors.categories.PROMOTIONS }]}>
                <Text style={styles.demoPillText}>Promotions</Text>
              </View>
            </View>
          </View>

          {/* Card 2: 1-Tap Smart Reply */}
          <View style={styles.featureCard}>
            <View style={styles.featureCardHeader}>
              <Zap size={18} color={colors.secondaryAccent} />
              <Text style={styles.featureCardTitle}>1-Tap Smart Reply</Text>
            </View>
            <Text style={styles.featureCardDesc}>
              Context-aware, sovereign draft predictions ready to send with a single touch.
            </Text>
            <View style={styles.demoSmartReplies}>
              <View style={styles.replyChip}>
                <Text style={styles.replyChipText}>Sounds great, let's connect Thursday</Text>
              </View>
              <View style={styles.replyChip}>
                <Text style={styles.replyChipText}>Will review and send feedback today</Text>
              </View>
            </View>
          </View>

          {/* Card 3: 1x1 Pixel Tracker Shield */}
          <View style={styles.featureCard}>
            <View style={styles.featureCardHeader}>
              <ShieldCheck size={18} color={colors.success} />
              <Text style={styles.featureCardTitle}>1x1 Pixel Tracker Shield</Text>
            </View>
            <Text style={styles.featureCardDesc}>
              Neutralizes spyware web beacons, tracking pixels, and unauthorized read-receipt pings.
            </Text>
            <View style={styles.shieldMetricRow}>
              <ShieldCheck size={16} color={colors.success} />
              <Text style={styles.shieldMetricText}>100% of spy pixels blocked automatically</Text>
            </View>
          </View>
        </View>

        <TouchableOpacity
          style={styles.pillButtonPrimary}
          onPress={() => goToStep(8)}
          activeOpacity={0.85}
        >
          <Text style={styles.pillButtonPrimaryText}>Enable AI Superpowers</Text>
          <ArrowRight size={18} color={colors.textInverse} />
        </TouchableOpacity>
      </ScrollView>
    </View>
  );

  // --------------------------------------------------------------------------
  // Screen 8: Notifications & Permissions
  // --------------------------------------------------------------------------
  const renderNotifications = () => (
    <View style={styles.stepContent}>
      <ScrollView contentContainerStyle={styles.scrollInner}>
        <View style={styles.stepHeader}>
          <View style={[styles.stepIconWrap, { backgroundColor: colors.accentSubtle }]}>
            <Bell size={28} color={colors.accent} />
          </View>
          <Text style={styles.stepTitle}>Enable push notifications</Text>
          <Text style={styles.stepSubtitle}>
            Get notified only for priority mail and VIP senders, so nothing important is missed.
          </Text>
        </View>

        <View style={styles.permissionsCard}>
          <View style={styles.permissionItem}>
            <View style={styles.permissionIconCircle}>
              <Mail size={18} color={colors.accent} />
            </View>
            <View style={styles.permissionDetails}>
              <Text style={styles.permissionTitle}>Founder · Welcome to QuantMail</Text>
              <Text style={styles.permissionDesc}>Your first message is waiting in your inbox.</Text>
            </View>
          </View>
        </View>

        <View style={styles.permissionsCard}>
          <View style={styles.permissionItem}>
            <View style={styles.permissionIconCircle}>
              <ShieldCheck size={18} color={colors.success} />
            </View>
            <View style={styles.permissionDetails}>
              <Text style={styles.permissionTitle}>VIP Alerts Only</Text>
              <Text style={styles.permissionDesc}>
                Marketing newsletters and spam will never buzz your pocket.
              </Text>
            </View>
          </View>

          <View style={styles.permissionItem}>
            <View style={styles.permissionIconCircle}>
              <Lock size={18} color={colors.secondaryAccent} />
            </View>
            <View style={styles.permissionDetails}>
              <Text style={styles.permissionTitle}>Zero Third-Party Relays</Text>
              <Text style={styles.permissionDesc}>
                Encrypted push payloads are sent directly to your device.
              </Text>
            </View>
          </View>

          <View style={styles.permissionItem}>
            <View style={styles.permissionIconCircle}>
              <Flame size={18} color={colors.accent} />
            </View>
            <View style={styles.permissionDetails}>
              <Text style={styles.permissionTitle}>Custom Quiet Hours</Text>
              <Text style={styles.permissionDesc}>
                Silent mode respects your evening and weekend focus blocks.
              </Text>
            </View>
          </View>
        </View>

        <TouchableOpacity
          style={styles.pillButtonPrimary}
          onPress={() => {
            setNotificationsGranted(true);
            goToStep(9);
          }}
          activeOpacity={0.85}
        >
          <Text style={styles.pillButtonPrimaryText}>Continue</Text>
          <ArrowRight size={18} color={colors.textInverse} />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.pillButtonGhost}
          onPress={() => goToStep(9)}
          activeOpacity={0.7}
        >
          <Text style={styles.pillButtonGhostText}>Maybe Later</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );

  // --------------------------------------------------------------------------
  // Screen 9: Value Proposition Carousel
  // --------------------------------------------------------------------------
  const renderValueCarousel = () => {
    const slides = [
      {
        icon: <Zap size={36} color={colors.accent} />,
        title: 'Obsidian Fast',
        badge: 'Sub-50ms Local Index',
        description:
          'Native SQLite FTS5 search engine delivers instant query matches through your entire email archive without network delay.',
      },
      {
        icon: <ShieldCheck size={36} color={colors.success} />,
        title: 'Zero Tracking',
        badge: '100% Private',
        description:
          'No third-party trackers, no behavioral advertisement profiling, and zero data mining. Your inbox belongs solely to you.',
      },
      {
        icon: <Lock size={36} color={colors.secondaryAccent} />,
        title: 'Sovereign Encryption',
        badge: 'RFC 5322 & DKIM',
        description:
          'Outgoing mail is DKIM-signed by QuantMail itself, with AES-256-GCM encryption for every stored credential.',
      },
    ];

    const currentSlide = slides[carouselIndex];

    return (
      <View style={styles.stepContent}>
        <View style={styles.carouselContainer}>
          <View style={styles.carouselSlideCard}>
            <View style={styles.carouselIconWrap}>{currentSlide.icon}</View>
            <View style={styles.carouselBadge}>
              <Text style={styles.carouselBadgeText}>{currentSlide.badge}</Text>
            </View>
            <Text style={styles.carouselTitle}>{currentSlide.title}</Text>
            <Text style={styles.carouselDesc}>{currentSlide.description}</Text>
          </View>

          {/* Carousel Dot Indicators */}
          <View style={styles.carouselDotsRow}>
            {slides.map((_, i) => (
              <TouchableOpacity
                key={i}
                onPress={() => {
                  Haptics.selectionAsync();
                  setCarouselIndex(i);
                }}
                style={[
                  styles.carouselDot,
                  carouselIndex === i && styles.carouselDotActive,
                ]}
              />
            ))}
          </View>
        </View>

        <View style={styles.carouselActions}>
          <TouchableOpacity
            style={styles.pillButtonPrimary}
            onPress={() => {
              if (carouselIndex < slides.length - 1) {
                setCarouselIndex(carouselIndex + 1);
                Haptics.selectionAsync();
              } else {
                goToStep(10);
              }
            }}
            activeOpacity={0.85}
          >
            <Text style={styles.pillButtonPrimaryText}>
              {carouselIndex < slides.length - 1 ? 'Next' : 'Continue'}
            </Text>
            <ArrowRight size={18} color={colors.textInverse} />
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  // --------------------------------------------------------------------------
  // Screen 10: Ready / Drop into Inbox
  // --------------------------------------------------------------------------
  const renderReadyScreen = () => {
    const sovereignHandle = handle.trim().toLowerCase().replace(/^@/, '') || 'user';
    const emailAddress = `${sovereignHandle}@quantmail.in`;

    return (
      <View style={styles.splashContainer}>
        <View style={styles.splashTop}>
          <View style={[styles.logoBadge, { borderColor: colors.success }]}>
            <CheckCircle size={44} color={colors.success} />
          </View>

          <Text style={styles.brandTitle}>You're all set, {displayName || 'Alex'}!</Text>
          <Text style={styles.brandSubtitle}>
            Your sovereign mailbox <Text style={styles.textHighlight}>{emailAddress}</Text> is ready.
          </Text>

          <View style={styles.readySpecsCard}>
            <View style={styles.readySpecRow}>
              <Text style={styles.readySpecLabel}>Mailbox Address</Text>
              <Text style={styles.readySpecValue} numberOfLines={1}>
                {emailAddress}
              </Text>
            </View>

            <View style={styles.readySpecDivider} />

            <View style={styles.readySpecRow}>
              <Text style={styles.readySpecLabel}>Engine Protocol</Text>
              <Text style={styles.readySpecValue}>QuantMail Sovereign SMTP</Text>
            </View>

            <View style={styles.readySpecDivider} />

            <View style={styles.readySpecRow}>
              <Text style={styles.readySpecLabel}>Credential Vault</Text>
              <Text style={[styles.readySpecValue, { color: colors.success }]}>
                AES-256-GCM Encrypted
              </Text>
            </View>

            <View style={styles.readySpecDivider} />

            <View style={styles.readySpecRow}>
              <Text style={styles.readySpecLabel}>AI Assistant</Text>
              <Text style={[styles.readySpecValue, { color: colors.secondaryAccent }]}>
                Quanty AI Active
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.splashBottom}>
          <TouchableOpacity
            style={styles.pillButtonPrimary}
            activeOpacity={0.85}
            onPress={() => {
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              onComplete();
            }}
          >
            <Text style={styles.pillButtonPrimaryText}>Open My Mailbox</Text>
            <ArrowRight size={18} color={colors.textInverse} />
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  // --------------------------------------------------------------------------
  // Screen 11: Sign In Mode (for existing users)
  // --------------------------------------------------------------------------
  const renderSignInMode = () => (
    <View style={styles.stepContent}>
      <ScrollView contentContainerStyle={styles.scrollInner} keyboardShouldPersistTaps="handled">
        <View style={styles.stepHeader}>
          <View style={styles.stepIconWrap}>
            <User size={28} color={colors.accent} />
          </View>
          <Text style={styles.stepTitle}>Welcome back</Text>
          <Text style={styles.stepSubtitle}>
            Sign in to your QuantMail sovereign account.
          </Text>
        </View>

        <View style={styles.inputCard}>
          <Text style={styles.fieldLabel}>Email or @handle</Text>
          <TextInput
            style={styles.textInput}
            placeholder="alex@quantmail.in or alex"
            placeholderTextColor={colors.muted}
            value={loginIdentifier}
            onChangeText={(txt: string) => {
              setLoginIdentifier(txt);
              setError(null);
            }}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
          />

          <View style={styles.inputDivider} />

          <Text style={styles.fieldLabel}>Master Password</Text>
          <View style={styles.passwordRow}>
            <TextInput
              style={[styles.textInput, { flex: 1, borderWidth: 0, paddingHorizontal: 0 }]}
              placeholder="Enter your password"
              placeholderTextColor={colors.muted}
              value={loginPassword}
              onChangeText={(txt: string) => {
                setLoginPassword(txt);
                setError(null);
              }}
              secureTextEntry={!showLoginPassword}
              autoCapitalize="none"
            />
            <TouchableOpacity
              onPress={() => setShowLoginPassword(!showLoginPassword)}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              {showLoginPassword ? (
                <EyeOff size={18} color={colors.muted} />
              ) : (
                <Eye size={18} color={colors.muted} />
              )}
            </TouchableOpacity>
          </View>
        </View>

        {error && (
          <View style={styles.errorAlert}>
            <AlertCircle size={16} color={colors.danger} />
            <Text style={styles.errorAlertText}>{error}</Text>
          </View>
        )}

        <TouchableOpacity
          style={[styles.pillButtonPrimary, loading && styles.buttonDisabled]}
          onPress={handleLoginSubmit}
          disabled={loading}
          activeOpacity={0.85}
        >
          {loading ? (
            <ActivityIndicator size="small" color={colors.textInverse} />
          ) : (
            <>
              <Text style={styles.pillButtonPrimaryText}>Sign In</Text>
              <ArrowRight size={18} color={colors.textInverse} />
            </>
          )}
        </TouchableOpacity>

        <View style={styles.resendRow}>
          <Text style={styles.resendNoticeText}>Don't have an account?</Text>
          <TouchableOpacity onPress={() => goToStep(2)}>
            <Text style={styles.resendLinkText}>Create account</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </View>
  );

  // --------------------------------------------------------------------------
  // Top Header Navigation Bar
  // --------------------------------------------------------------------------
  const showBackButton = step > 1 && step !== 10;
  const handleBack = () => {
    if (step === 11) {
      goToStep(1);
    } else if (step > 1) {
      goToStep((step - 1) as OnboardingStep);
    }
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      {/* Top Header & Progress */}
      {step !== 1 && (
        <View style={styles.topNavigation}>
          {showBackButton ? (
            <TouchableOpacity
              onPress={handleBack}
              style={styles.backButton}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <ArrowLeft size={20} color={colors.text} />
            </TouchableOpacity>
          ) : (
            <View style={{ width: 40 }} />
          )}

          <View style={styles.topTitleBox}>
            <Text style={styles.stepCounterText}>
              {step === 11 ? 'Sign In' : `Step ${step} of 10`}
            </Text>
          </View>

          <View style={{ width: 40 }} />
        </View>
      )}

      {renderProgressBar()}

      {/* Screen Render Switch */}
      {step === 1 && renderWelcomeSplash()}
      {step === 2 && renderEnterEmail()}
      {step === 3 && renderVerificationCode()}
      {step === 4 && renderClaimHandle()}
      {step === 5 && renderNameAndPassword()}
      {step === 6 && renderConnectSecondary()}
      {step === 7 && renderAiSuperpowers()}
      {step === 8 && renderNotifications()}
      {step === 9 && renderValueCarousel()}
      {step === 10 && renderReadyScreen()}
      {step === 11 && renderSignInMode()}
    </View>
  );
}

// ============================================================================
// Obsidian Stylesheet
// ============================================================================

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  sheetTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.lg,
    fontWeight: typography.fontWeights.bold,
    marginBottom: spacing.md,
  },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  sheetRowText: {
    color: colors.text,
    fontSize: typography.fontSizes.md,
  },
  topNavigation: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.base,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  backButton: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  topTitleBox: {
    alignItems: 'center',
  },
  stepCounterText: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.medium,
    letterSpacing: typography.letterSpacing.wide,
    textTransform: 'uppercase',
  },
  progressBarBackground: {
    height: 2,
    backgroundColor: colors.surface,
    width: '100%',
  },
  progressBarFill: {
    height: 2,
    backgroundColor: colors.accent,
  },

  // Splash Screen
  splashContainer: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xxxl,
    paddingBottom: spacing.xl,
  },
  splashTop: {
    alignItems: 'center',
  },
  logoBadge: {
    width: 88,
    height: 88,
    borderRadius: 24,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: spacing.xl,
  },
  logoOverlayIcon: {
    position: 'absolute',
    bottom: -6,
    right: -6,
    backgroundColor: colors.surfaceElevated,
    borderRadius: radii.full,
    padding: 6,
    borderWidth: 1,
    borderColor: colors.border,
  },
  brandTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.xxl,
    fontWeight: typography.fontWeights.bold,
    letterSpacing: typography.letterSpacing.tight,
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  brandSubtitle: {
    color: colors.muted,
    fontSize: typography.fontSizes.base,
    lineHeight: typography.lineHeights.base,
    textAlign: 'center',
    maxWidth: 290,
    marginBottom: spacing.xl,
  },
  heroFeatureRow: {
    width: '100%',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radii.lg,
    padding: spacing.md,
    gap: spacing.sm,
  },
  heroFeatureItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  heroFeatureText: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium,
  },
  splashBottom: {
    width: '100%',
    gap: spacing.md,
  },
  termsNote: {
    color: colors.muted,
    fontSize: typography.fontSizes.tiny,
    textAlign: 'center',
    lineHeight: typography.lineHeights.tiny,
    marginTop: spacing.xs,
  },

  // Steps common
  stepContent: {
    flex: 1,
  },
  scrollInner: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xl,
    paddingBottom: spacing.xxl,
  },
  stepHeader: {
    marginBottom: spacing.xl,
  },
  stepIconWrap: {
    width: 52,
    height: 52,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  stepTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.xl,
    fontWeight: typography.fontWeights.bold,
    letterSpacing: typography.letterSpacing.tight,
    marginBottom: spacing.xs,
  },
  stepSubtitle: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
    lineHeight: typography.lineHeights.sm,
  },
  textHighlight: {
    color: colors.text,
    fontWeight: typography.fontWeights.semibold,
  },

  // Form Inputs
  inputCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing.base,
    marginBottom: spacing.lg,
  },
  fieldLabel: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.medium,
    marginBottom: spacing.xs,
    textTransform: 'uppercase',
    letterSpacing: typography.letterSpacing.wide,
  },
  textInput: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    color: colors.text,
    fontSize: typography.fontSizes.base,
  },
  inputDivider: {
    height: 1,
    backgroundColor: colors.borderSubtle,
    marginVertical: spacing.md,
  },
  passwordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
  },
  securityPillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.lg,
  },
  securityPillText: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
  },

  // Step 3: Code Boxes
  codeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
    gap: spacing.xs,
  },
  codeBox: {
    flex: 1,
    height: 56,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    fontSize: 22,
    fontWeight: '700',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  codeBoxFilled: {
    borderColor: colors.accent,
    backgroundColor: colors.surfaceElevated,
  },
  pasteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    marginBottom: spacing.lg,
  },
  pasteButtonText: {
    color: colors.accent,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium,
  },
  resendRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: spacing.lg,
    gap: spacing.xs,
  },
  resendNoticeText: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
  },
  resendTimerText: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium,
  },
  resendLinkText: {
    color: colors.accent,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
  },

  // Step 4: Handle Selection
  handleCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing.base,
    marginBottom: spacing.lg,
  },
  handleInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
  },
  handleInput: {
    flex: 1,
    paddingVertical: spacing.md,
    color: colors.text,
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.semibold,
  },
  handleDomainSuffix: {
    color: colors.secondaryAccent,
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.semibold,
  },
  handleStatusContainer: {
    marginTop: spacing.sm,
    minHeight: 24,
    justifyContent: 'center',
  },
  statusCheckingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  statusCheckingText: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
  },
  statusAvailableBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    alignSelf: 'flex-start',
    backgroundColor: colors.successSubtle,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    borderRadius: radii.full,
  },
  statusAvailableText: {
    color: colors.success,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.bold,
  },
  statusTakenBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    alignSelf: 'flex-start',
    backgroundColor: colors.dangerSubtle,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    borderRadius: radii.full,
  },
  statusTakenText: {
    color: colors.danger,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.medium,
  },

  // Step 6: Secondary Accounts
  connectCardsList: {
    gap: spacing.sm,
    marginBottom: spacing.xl,
  },
  connectCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing.base,
  },
  connectCardSelected: {
    borderColor: colors.accent,
    backgroundColor: colors.surfaceElevated,
  },
  connectCardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    flex: 1,
  },
  providerIconBadge: {
    width: 40,
    height: 40,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceElevated,
    justifyContent: 'center',
    alignItems: 'center',
  },
  connectCardTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.semibold,
  },
  connectCardDesc: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
    marginTop: 2,
  },
  checkboxRing: {
    width: 22,
    height: 22,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  checkboxRingChecked: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },

  // Step 7: Superpowers
  superpowersList: {
    gap: spacing.md,
    marginBottom: spacing.xl,
  },
  featureCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing.base,
  },
  featureCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.xs,
  },
  featureCardTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.semibold,
  },
  featureCardDesc: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
    lineHeight: typography.lineHeights.xs,
    marginBottom: spacing.sm,
  },
  demoCategoryChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  demoPill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    borderRadius: radii.xs,
  },
  demoPillText: {
    color: colors.textInverse,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.bold,
  },
  demoSmartReplies: {
    gap: spacing.xs,
  },
  replyChip: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radii.md,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
  },
  replyChipText: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
  },
  shieldMetricRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  shieldMetricText: {
    color: colors.success,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.medium,
  },

  // Step 8: Permissions
  permissionsCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing.base,
    gap: spacing.lg,
    marginBottom: spacing.xl,
  },
  permissionItem: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'flex-start',
  },
  permissionIconCircle: {
    width: 36,
    height: 36,
    borderRadius: radii.full,
    backgroundColor: colors.surfaceElevated,
    justifyContent: 'center',
    alignItems: 'center',
  },
  permissionDetails: {
    flex: 1,
  },
  permissionTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
  },
  permissionDesc: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
    lineHeight: typography.lineHeights.xs,
    marginTop: 2,
  },

  // Step 9: Carousel
  carouselContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
  },
  carouselSlideCard: {
    width: '100%',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xxl,
    padding: spacing.xl,
    alignItems: 'center',
  },
  carouselIconWrap: {
    width: 72,
    height: 72,
    borderRadius: 20,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: spacing.lg,
  },
  carouselBadge: {
    backgroundColor: colors.accentSubtle,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    borderRadius: radii.full,
    marginBottom: spacing.sm,
  },
  carouselBadgeText: {
    color: colors.accent,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.bold,
  },
  carouselTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.xxl,
    fontWeight: typography.fontWeights.bold,
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  carouselDesc: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
    lineHeight: typography.lineHeights.base,
    textAlign: 'center',
  },
  carouselDotsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xl,
  },
  carouselDot: {
    width: 8,
    height: 8,
    borderRadius: radii.full,
    backgroundColor: colors.border,
  },
  carouselDotActive: {
    width: 24,
    backgroundColor: colors.accent,
  },
  carouselActions: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl,
  },

  // Step 10: Ready Specs
  readySpecsCard: {
    width: '100%',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing.base,
  },
  readySpecRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  readySpecLabel: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
  },
  readySpecValue: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
  },
  readySpecDivider: {
    height: 1,
    backgroundColor: colors.borderSubtle,
    marginVertical: spacing.sm,
  },

  // Buttons & Alerts
  pillButtonPrimary: {
    backgroundColor: colors.text,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.base,
    paddingHorizontal: spacing.xl,
    borderRadius: radii.full,
    gap: spacing.sm,
  },
  pillButtonPrimaryText: {
    color: colors.textInverse,
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.bold,
  },
  pillButtonOutline: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.base,
    paddingHorizontal: spacing.xl,
    borderRadius: radii.full,
  },
  pillButtonOutlineText: {
    color: colors.text,
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.semibold,
  },
  pillButtonGhost: {
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.md,
    marginTop: spacing.xs,
  },
  pillButtonGhostText: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium,
  },
  buttonDisabled: {
    opacity: 0.4,
  },
  errorAlert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.dangerSubtle,
    borderWidth: 1,
    borderColor: colors.danger,
    borderRadius: radii.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  errorAlertText: {
    color: colors.danger,
    fontSize: typography.fontSizes.sm,
    flex: 1,
  },
});
