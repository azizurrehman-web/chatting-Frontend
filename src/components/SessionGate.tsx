import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  FileText,
  Mail,
  MessageSquare,
  Phone,
  User,
} from 'lucide-react';
import {
  completeProfile,
  requestOtp,
  resolveMediaUrl,
  uploadAvatarImage,
  verifyOtp,
} from '../lib/api.ts';
import type { AuthChannel, SessionUser } from '../types.ts';

type LoginStep = 'entry' | 'otp' | 'name' | 'dp' | 'description';

interface SessionGateProps {
  onAuthenticated: (token: string, user: SessionUser) => void;
}

const COUNTRY_CODES = [
  { code: '+92', label: 'PK +92' },
  { code: '+91', label: 'IN +91' },
  { code: '+1', label: 'US +1' },
  { code: '+44', label: 'UK +44' },
  { code: '+971', label: 'UAE +971' },
  { code: '+966', label: 'SA +966' },
];

const STEPS: { id: LoginStep; label: string }[] = [
  { id: 'entry', label: 'Login' },
  { id: 'otp', label: 'OTP' },
  { id: 'name', label: 'Name' },
  { id: 'dp', label: 'DP' },
  { id: 'description', label: 'About' },
];

function GoogleMark() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

export function SessionGate({ onAuthenticated }: SessionGateProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [step, setStep] = useState<LoginStep>('entry');
  const [channel, setChannel] = useState<AuthChannel>('phone');
  const [countryCode, setCountryCode] = useState('+92');
  const [phoneInput, setPhoneInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [target, setTarget] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [onboardingToken, setOnboardingToken] = useState<string>('');
  const [displayName, setDisplayName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string>('');
  const [avatarPreview, setAvatarPreview] = useState<string>('');
  const [description, setDescription] = useState('');
  const [uploadingDp, setUploadingDp] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currentStepIdx = STEPS.findIndex((s) => s.id === step);

  const handleRequestOtp = async (e?: FormEvent) => {
    e?.preventDefault();
    setError(null);

    if (channel === 'phone') {
      const digits = phoneInput.replace(/\D/g, '');
      if (digits.length < 6) {
        setError('Enter a valid phone number.');
        return;
      }
      const combined = phoneInput.trim().startsWith('+')
        ? phoneInput.trim()
        : `${countryCode}${digits}`;

      setLoading(true);
      try {
        const res = await requestOtp({ channel: 'phone', phone: combined });
        setTarget(res.target);
        setOtpInput('');
        setStep('otp');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to send SMS verification code');
      } finally {
        setLoading(false);
      }
    } else {
      const cleaned = emailInput.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
        setError('Enter a valid Google Gmail address.');
        return;
      }

      setLoading(true);
      try {
        const res = await requestOtp({ channel: 'email', email: cleaned });
        setTarget(res.target);
        setOtpInput('');
        setStep('otp');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to send Gmail verification code');
      } finally {
        setLoading(false);
      }
    }
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    const code = otpInput.replace(/\D/g, '').slice(0, 6);
    if (code.length !== 6) {
      setError('Enter the 6-digit verification code.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await verifyOtp({
        channel,
        phone: channel === 'phone' ? target : undefined,
        email: channel === 'email' ? target : undefined,
        code,
      });
      if (!res.isNewUser) {
        onAuthenticated(res.token, res.user);
        return;
      }
      setOnboardingToken(res.onboardingToken);
      setStep('name');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid verification code');
    } finally {
      setLoading(false);
    }
  };

  const handleNameNext = (e: FormEvent) => {
    e.preventDefault();
    if (displayName.trim().length < 2) {
      setError('Please enter your name (at least 2 characters).');
      return;
    }
    setError(null);
    setStep('dp');
  };

  const handleDpFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please choose a valid image file (JPG, PNG, WebP, or GIF).');
      return;
    }
    setUploadingDp(true);
    setError(null);
    try {
      const localUrl = URL.createObjectURL(file);
      setAvatarPreview(localUrl);
      const uploadedUrl = await uploadAvatarImage({
        file,
        onboardingToken,
      });
      setAvatarUrl(uploadedUrl);
    } catch (err) {
      setAvatarPreview('');
      setAvatarUrl('');
      setError(err instanceof Error ? err.message : 'Could not upload DP');
    } finally {
      setUploadingDp(false);
    }
  };

  const handleFinish = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await completeProfile({
        onboardingToken,
        displayName: displayName.trim(),
        avatarUrl: avatarUrl || undefined,
        description: description.trim() || 'Hey there! I am using HM Chat.',
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile');
    } finally {
      setLoading(false);
    }
  };

  const previewImageSrc = avatarPreview || resolveMediaUrl(avatarUrl);

  return (
    <div className="flex h-full w-full flex-col bg-[#f0f2f5] dark:bg-[#0b141a]">
      <div className="h-44 w-full bg-[#008069] dark:bg-[#005c4b]" />

      <div className="-mt-28 flex flex-1 items-start justify-center px-4 pb-10">
        <div className="w-full max-w-lg overflow-hidden rounded-2xl bg-white p-7 shadow-xl sm:p-9 dark:bg-[#202c33]">
          {/* Brand header */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#008069] text-white">
                <MessageSquare className="h-5 w-5" />
              </div>
              <span className="text-lg font-bold tracking-tight text-[#111b21] dark:text-[#e9edef]">
                HM Chat
              </span>
            </div>

            {step !== 'entry' && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  if (step === 'otp') setStep('entry');
                  else if (step === 'name') setStep('otp');
                  else if (step === 'dp') setStep('name');
                  else if (step === 'description') setStep('dp');
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#54656f] hover:text-[#111b21] dark:text-[#aebac1] dark:hover:text-white"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back</span>
              </button>
            )}
          </div>

          {/* 5-step progress indicator */}
          <div className="mt-6 flex items-center gap-1.5">
            {STEPS.map((item, idx) => {
              const done = idx < currentStepIdx;
              const active = idx === currentStepIdx;
              return (
                <div key={item.id} className="flex flex-1 flex-col gap-1.5">
                  <div
                    className={`h-1 w-full rounded-full transition-colors ${
                      done || active
                        ? 'bg-[#008069] dark:bg-[#00a884]'
                        : 'bg-slate-200 dark:bg-white/10'
                    }`}
                  />
                  <span
                    className={`truncate text-[10.5px] font-medium ${
                      active
                        ? 'text-[#008069] dark:text-[#00a884]'
                        : done
                          ? 'text-[#111b21] dark:text-[#e9edef]'
                          : 'text-[#667781] dark:text-[#8696a0]'
                    }`}
                  >
                    {item.label}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Step 1: Phone Number OR Continue with Google (Gmail) */}
          {step === 'entry' && (
            <form onSubmit={handleRequestOtp} className="mt-7 flex flex-col gap-4">
              {channel === 'phone' ? (
                <>
                  <div>
                    <h1 className="text-xl font-bold text-[#111b21] dark:text-[#e9edef]">
                      Sign in with phone number
                    </h1>
                    <p className="mt-1.5 text-sm text-[#54656f] dark:text-[#aebac1]">
                      We will send a 6-digit OTP via SMS directly to this phone number.
                    </p>
                  </div>

                  <div className="flex gap-2">
                    <select
                      aria-label="Country code"
                      value={countryCode}
                      onChange={(e) => setCountryCode(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-3 text-sm font-medium text-[#111b21] outline-none focus:border-[#008069] dark:border-white/15 dark:bg-[#2a3942] dark:text-[#e9edef]"
                    >
                      {COUNTRY_CODES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                    <div className="relative flex-1">
                      <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667781]" />
                      <input
                        type="tel"
                        inputMode="tel"
                        value={phoneInput}
                        onChange={(e) => setPhoneInput(e.target.value)}
                        placeholder="300 1234567"
                        autoFocus
                        className="w-full rounded-lg border border-slate-300 bg-white py-3 pl-9 pr-3 text-sm tabular-nums text-[#111b21] outline-none focus:border-[#008069] dark:border-white/15 dark:bg-[#2a3942] dark:text-[#e9edef]"
                      />
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <h1 className="text-xl font-bold text-[#111b21] dark:text-[#e9edef]">
                      Continue with Google
                    </h1>
                    <p className="mt-1.5 text-sm text-[#54656f] dark:text-[#aebac1]">
                      Enter your Gmail address — we will send a 6-digit OTP directly to your Gmail inbox.
                    </p>
                  </div>

                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667781]" />
                    <input
                      type="email"
                      inputMode="email"
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      placeholder="name@gmail.com"
                      autoFocus
                      className="w-full rounded-lg border border-slate-300 bg-white py-3 pl-9 pr-3 text-sm text-[#111b21] outline-none focus:border-[#008069] dark:border-white/15 dark:bg-[#2a3942] dark:text-[#e9edef]"
                    />
                  </div>
                </>
              )}

              {error && (
                <p className="rounded-lg bg-red-50 px-3 py-2 text-xs leading-relaxed text-red-700 dark:bg-red-950/40 dark:text-red-300">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#008069] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#016a57] disabled:opacity-60"
              >
                <span>
                  {loading
                    ? channel === 'phone'
                      ? 'Sending SMS...'
                      : 'Sending email...'
                    : 'Send verification code'}
                </span>
                <ArrowRight className="h-4 w-4" />
              </button>

              <div className="flex items-center gap-3 py-1">
                <div className="h-px flex-1 bg-slate-200 dark:bg-white/10" />
                <span className="text-xs text-[#667781] dark:text-[#8696a0]">or</span>
                <div className="h-px flex-1 bg-slate-200 dark:bg-white/10" />
              </div>

              {channel === 'phone' ? (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setChannel('email');
                  }}
                  className="inline-flex items-center justify-center gap-2.5 rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-[#111b21] transition-colors hover:bg-slate-50 dark:border-white/15 dark:bg-[#2a3942] dark:text-[#e9edef] dark:hover:bg-[#32434d]"
                >
                  <GoogleMark />
                  <span>Continue with Google</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setChannel('phone');
                  }}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-[#111b21] transition-colors hover:bg-slate-50 dark:border-white/15 dark:bg-[#2a3942] dark:text-[#e9edef] dark:hover:bg-[#32434d]"
                >
                  <Phone className="h-4 w-4 text-[#008069] dark:text-[#00a884]" />
                  <span>Use phone number instead</span>
                </button>
              )}
            </form>
          )}

          {/* Step 2: OTP Verification (Strictly SMS or Gmail inbox — never shown inside app) */}
          {step === 'otp' && (
            <form onSubmit={handleVerifyOtp} className="mt-7 flex flex-col gap-4">
              <div>
                <h1 className="text-xl font-bold text-[#111b21] dark:text-[#e9edef]">
                  Verify {target}
                </h1>
                <p className="mt-1.5 text-sm text-[#54656f] dark:text-[#aebac1]">
                  {channel === 'phone' ? (
                    <>
                      Check your SMS messages on <strong>{target}</strong> and enter the 6-digit code below.
                    </>
                  ) : (
                    <>
                      Check your Gmail inbox at <strong>{target}</strong> and enter the 6-digit code below.
                    </>
                  )}
                </p>
              </div>

              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={otpInput}
                onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="Enter 6-digit code"
                autoFocus
                className="w-full rounded-lg border border-slate-300 bg-white px-4 py-3.5 text-center font-mono text-xl font-semibold tracking-[0.45em] tabular-nums text-[#111b21] outline-none focus:border-[#008069] dark:border-white/15 dark:bg-[#2a3942] dark:text-[#e9edef]"
              />

              {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#008069] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#016a57] disabled:opacity-60"
              >
                <span>{loading ? 'Verifying...' : 'Verify code'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => handleRequestOtp()}
                disabled={loading}
                className="text-xs font-medium text-[#008069] hover:underline dark:text-[#00a884]"
              >
                {channel === 'phone' ? 'Resend SMS code' : 'Resend Gmail code'}
              </button>
            </form>
          )}

          {/* Step 3: Name */}
          {step === 'name' && (
            <form onSubmit={handleNameNext} className="mt-7 flex flex-col gap-4">
              <div>
                <h1 className="text-xl font-bold text-[#111b21] dark:text-[#e9edef]">
                  Enter your name
                </h1>
                <p className="mt-1.5 text-sm text-[#54656f] dark:text-[#aebac1]">
                  This name will be shown to your contacts when you chat or call.
                </p>
              </div>

              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667781]" />
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Your full name"
                  maxLength={40}
                  autoFocus
                  className="w-full rounded-lg border border-slate-300 bg-white py-3 pl-9 pr-4 text-sm text-[#111b21] outline-none focus:border-[#008069] dark:border-white/15 dark:bg-[#2a3942] dark:text-[#e9edef]"
                />
              </div>

              {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

              <button
                type="submit"
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#008069] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#016a57]"
              >
                <span>Continue to DP</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          )}

          {/* Step 4: Upload DP */}
          {step === 'dp' && (
            <div className="mt-7 flex flex-col items-center gap-5">
              <div className="w-full text-left">
                <h1 className="text-xl font-bold text-[#111b21] dark:text-[#e9edef]">
                  Add your profile photo (DP)
                </h1>
                <p className="mt-1.5 text-sm text-[#54656f] dark:text-[#aebac1]">
                  Choose a photo for your account, or continue with your initials.
                </p>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={handleDpFileChange}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadingDp}
                className="group relative flex h-32 w-32 items-center justify-center overflow-hidden rounded-full border-2 border-dashed border-[#008069]/40 bg-[#f0f2f5] text-[#008069] transition-colors hover:border-[#008069] dark:bg-[#2a3942] dark:text-[#00a884]"
              >
                {previewImageSrc ? (
                  <img
                    src={previewImageSrc}
                    alt="Profile preview"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-1.5">
                    <Camera className="h-8 w-8" />
                    <span className="text-xs font-medium">Upload DP</span>
                  </div>
                )}

                {previewImageSrc && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100">
                    <Camera className="h-6 w-6" />
                  </div>
                )}
              </button>

              {uploadingDp && (
                <p className="text-xs text-[#667781] dark:text-[#aebac1]">Uploading photo...</p>
              )}

              {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setStep('description');
                }}
                disabled={uploadingDp}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#008069] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#016a57] disabled:opacity-60"
              >
                <span>{avatarUrl ? 'Continue to description' : 'Skip DP & continue'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Step 5: About / Description */}
          {step === 'description' && (
            <form onSubmit={handleFinish} className="mt-7 flex flex-col gap-4">
              <div>
                <h1 className="text-xl font-bold text-[#111b21] dark:text-[#e9edef]">
                  Add your description
                </h1>
                <p className="mt-1.5 text-sm text-[#54656f] dark:text-[#aebac1]">
                  Write a short About note for your profile, then open HM Chat.
                </p>
              </div>

              <div className="relative">
                <FileText className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-[#667781]" />
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Hey there! I am using HM Chat."
                  maxLength={160}
                  autoFocus
                  className="w-full resize-none rounded-lg border border-slate-300 bg-white py-3 pl-9 pr-4 text-sm text-[#111b21] outline-none focus:border-[#008069] dark:border-white/15 dark:bg-[#2a3942] dark:text-[#e9edef]"
                />
                <p className="mt-1 text-right text-[11px] tabular-nums text-[#667781] dark:text-[#8696a0]">
                  {description.length} / 160
                </p>
              </div>

              {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#008069] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#016a57] disabled:opacity-60"
              >
                <Check className="h-4 w-4" />
                <span>{loading ? 'Opening HM Chat...' : 'Save & Open HM Chat'}</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
