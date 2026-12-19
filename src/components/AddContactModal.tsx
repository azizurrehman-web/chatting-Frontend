import { useState, type FormEvent } from 'react';
import { Mail, Phone, UserPlus, X } from 'lucide-react';

interface AddContactModalProps {
  open: boolean;
  onClose: () => void;
  onAdd: (payload: { name: string; phone?: string; email?: string }) => Promise<void>;
}

const COUNTRY_CODES = [
  { code: '+92', label: 'PK +92' },
  { code: '+91', label: 'IN +91' },
  { code: '+1', label: 'US +1' },
  { code: '+44', label: 'UK +44' },
  { code: '+971', label: 'UAE +971' },
  { code: '+966', label: 'SA +966' },
];

export function AddContactModal({ open, onClose, onAdd }: AddContactModalProps) {
  const [mode, setMode] = useState<'phone' | 'email'>('phone');
  const [name, setName] = useState('');
  const [countryCode, setCountryCode] = useState('+92');
  const [phoneInput, setPhoneInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Enter a name for this contact.');
      return;
    }

    setError(null);
    if (mode === 'phone') {
      const digits = phoneInput.replace(/\D/g, '');
      if (digits.length < 6) {
        setError('Enter a valid phone number.');
        return;
      }
      const fullPhone = phoneInput.trim().startsWith('+')
        ? phoneInput.trim()
        : `${countryCode}${digits}`;

      setSubmitting(true);
      try {
        await onAdd({ name: name.trim(), phone: fullPhone });
        setName('');
        setPhoneInput('');
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to save contact');
      } finally {
        setSubmitting(false);
      }
    } else {
      const cleaned = emailInput.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
        setError('Enter a valid Gmail address.');
        return;
      }

      setSubmitting(true);
      try {
        await onAdd({ name: name.trim(), email: cleaned });
        setName('');
        setEmailInput('');
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to save contact');
      } finally {
        setSubmitting(false);
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
      <form
        onSubmit={handleSubmit}
        className="flex w-full max-w-md flex-col gap-4 rounded-2xl bg-white p-6 shadow-2xl dark:bg-[#202c33]"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-[#008069] dark:text-[#00a884]" />
            <h3 className="text-base font-semibold text-[#111b21] dark:text-[#e9edef]">
              Save new contact
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#f0f2f5] p-1 dark:bg-[#2a3942]">
          <button
            type="button"
            onClick={() => {
              setMode('phone');
              setError(null);
            }}
            className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
              mode === 'phone'
                ? 'bg-white text-[#111b21] shadow-xs dark:bg-[#111b21] dark:text-[#e9edef]'
                : 'text-[#54656f] dark:text-[#aebac1]'
            }`}
          >
            Phone number
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('email');
              setError(null);
            }}
            className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
              mode === 'email'
                ? 'bg-white text-[#111b21] shadow-xs dark:bg-[#111b21] dark:text-[#e9edef]'
                : 'text-[#54656f] dark:text-[#aebac1]'
            }`}
          >
            Gmail address
          </button>
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="contact-name"
            className="text-xs font-medium text-[#54656f] dark:text-[#aebac1]"
          >
            Name
          </label>
          <input
            id="contact-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Ali Khan"
            maxLength={48}
            autoFocus
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#008069] dark:border-white/10 dark:bg-[#2a3942] dark:text-[#e9edef]"
          />
        </div>

        {mode === 'phone' ? (
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="contact-phone"
              className="text-xs font-medium text-[#54656f] dark:text-[#aebac1]"
            >
              Phone number
            </label>
            <div className="flex gap-2">
              <select
                aria-label="Country code"
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#008069] dark:border-white/10 dark:bg-[#2a3942] dark:text-[#e9edef]"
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
                  id="contact-phone"
                  type="tel"
                  inputMode="tel"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="300 1234567"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm tabular-nums text-[#111b21] outline-none focus:border-[#008069] dark:border-white/10 dark:bg-[#2a3942] dark:text-[#e9edef]"
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="contact-email"
              className="text-xs font-medium text-[#54656f] dark:text-[#aebac1]"
            >
              Gmail address
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667781]" />
              <input
                id="contact-email"
                type="email"
                inputMode="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="friend@gmail.com"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm text-[#111b21] outline-none focus:border-[#008069] dark:border-white/10 dark:bg-[#2a3942] dark:text-[#e9edef]"
              />
            </div>
          </div>
        )}

        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

        <div className="mt-1 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-sm font-medium text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-[#008069] px-5 py-2 text-sm font-medium text-white hover:bg-[#016a57] disabled:opacity-50"
          >
            {submitting ? 'Saving...' : 'Save contact'}
          </button>
        </div>
      </form>
    </div>
  );
}
