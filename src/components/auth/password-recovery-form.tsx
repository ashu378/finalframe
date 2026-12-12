'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Eye, EyeOff } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useAuthActions } from '@convex-dev/auth/react';
import { useQuery } from 'convex/react';
import { api } from '../../../convex/_generated/api';

const inputClass = 'mt-1.5 h-12 w-full rounded-xl border border-border bg-background px-4 text-base focus:outline-none focus:ring-2 focus:ring-primary aria-invalid:border-destructive';
const minimumLength = 8;
const passwordFields = [
  { id: 'recovery-password', name: 'password', label: 'New password' },
  { id: 'recovery-confirm', name: 'confirmPassword', label: 'Confirm new password' },
] as const;

export function PasswordRecoveryForm({ mode }: { mode: 'request' | 'reset' }) {
  const params = useSearchParams();
  const { signIn } = useAuthActions();
  const availability = useQuery(api.auth.emailAvailability, {});
  const [email, setEmail] = useState(params.get('email') || '');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<'' | 'code' | 'unconfirmed' | 'navigation'>('');
  const [sent, setSent] = useState(false);
  const [cooldown, setCooldown] = useState(false);
  const [visible, setVisible] = useState({ password: false, confirmPassword: false });
  const [tooShort, setTooShort] = useState(false);
  const [match, setMatch] = useState<boolean | null>(null);
  const [invalidCode, setInvalidCode] = useState(false);
  const enabled = availability?.enabled === true;

  // Inspect the actual inputs, including manager autofill. Keep only validation
  // flags in React state, never a second copy of either password.
  function checkFields(form: HTMLFormElement, submit: boolean) {
    const data = new FormData(form);
    const password = String(data.get('password') ?? '');
    const confirmation = String(data.get('confirmPassword') ?? '');
    const code = String(data.get('code') ?? '').trim();
    const short = password.length < minimumLength;
    const matches = !!password && confirmation === password;
    const validCode = /^[0-9]{6}$/.test(code);
    setTooShort(short && (submit || password.length > 0));
    setMatch(confirmation || submit ? matches : null);
    if (submit) setInvalidCode(!validCode);
    if (!submit) return;
    const field = !validCode ? 'code' : short ? 'password' : !matches ? 'confirmPassword' : null;
    if (field) {
      (form.elements.namedItem(field) as HTMLInputElement | null)?.focus();
      return;
    }
    return { code, newPassword: password };
  }

  async function requestCode() {
    if (pending || cooldown || !enabled) return;
    setPending(true); setError('');
    try { await signIn('password', { flow: 'reset', email: email.trim().toLowerCase() }); }
    catch { /* Same response for unknown accounts, throttling and provider failure. */ }
    finally { setPending(false); setSent(true); setCooldown(true); setTimeout(() => setCooldown(false), 60_000); }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !enabled) return;
    if (mode === 'request') { await requestCode(); return; }
    setError('');
    const fields = checkFields(event.currentTarget, true);
    if (!fields) return;
    setPending(true);
    setVisible({ password: false, confirmPassword: false });
    setSent(false);
    try {
      const result = await signIn('password', { flow: 'reset-verification', email: email.trim().toLowerCase(), ...fields });
      if (!result.signingIn) throw new Error('Sign-in not confirmed');
    } catch (cause) {
      const rejected = cause instanceof Error && /\bRESET_CODE_NOT_ACCEPTED\b/.test(cause.message);
      setError(rejected ? 'code' : 'unconfirmed');
      setPending(false);
      return;
    }
    try {
      window.location.replace('/dashboard');
    } catch {
      setError('navigation');
      setPending(false);
    }
  }

  return <div className="ff-card p-5 sm:p-8">
    <h1 className="ff-display text-3xl font-semibold">{mode === 'request' ? 'Forgot your password?' : 'Choose a new password.'}</h1>
    <p className="mt-2 text-sm leading-6 text-muted-foreground">{mode === 'request' ? 'We’ll email you a six-digit code. Your password stays unchanged until you use it.' : 'Use the most recent code we emailed you. It works once and is valid for 10 minutes.'}</p>
    {availability === undefined ? <p role="status" className="mt-6">Checking email availability…</p> : !enabled ? <p role="status" className="mt-6">Email recovery is being configured. Please try again shortly.</p> : <form onSubmit={submit} className="mt-5 space-y-4" aria-busy={pending}>
      <div><label htmlFor="recovery-email" className="text-sm font-semibold">Email address</label><input id="recovery-email" type="email" autoComplete="email" required value={email} onChange={e => { setEmail(e.target.value); setError(''); }} className={inputClass} /></div>
      {mode === 'reset' ? <>
        <div>
          <label htmlFor="recovery-code" className="text-sm font-semibold">Six-digit code</label>
          <input id="recovery-code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
            required className={inputClass} aria-invalid={invalidCode} aria-describedby={invalidCode ? 'recovery-code-error' : undefined}
            onChange={e => {setError(''); setInvalidCode(!!e.target.value && !/^\d{1,6}$/.test(e.target.value));}}
            onInvalid={() => setInvalidCode(true)} />
          {invalidCode && <p role="alert" id="recovery-code-error" className="mt-1 text-sm text-destructive">Enter the six digits from your latest email.</p>}
        </div>
        {passwordFields.map(({id, name, label}) => {
          const confirm = name === 'confirmPassword';
          const invalid = confirm ? match === false : tooShort;
          const shown = visible[name];
          const target = confirm ? 'password confirmation' : 'new password';
          return <div key={name}>
            <label htmlFor={id} className="text-sm font-semibold">{label}</label>
            <div className="relative">
              <input id={id} name={name} type={shown ? 'text' : 'password'} autoComplete="new-password"
                minLength={minimumLength} required aria-invalid={invalid} aria-describedby={id+'-hint'}
                className={inputClass+' pr-14'}
                onChange={e => {setError(''); if (e.currentTarget.form) checkFields(e.currentTarget.form, false);}}
                onInvalid={e => {if (e.currentTarget.form) checkFields(e.currentTarget.form, true);}} />
              <button type="button" aria-label={(shown ? 'Hide ' : 'Show ')+target} aria-controls={id} aria-pressed={shown}
                className="absolute bottom-0 right-0 grid size-12 place-items-center rounded-xl text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                onClick={() => setVisible(current => ({...current, [name]: !current[name]}))}>
                {shown ? <EyeOff className="size-5" aria-hidden="true" /> : <Eye className="size-5" aria-hidden="true" />}
              </button>
            </div>
            <p id={id+'-hint'} aria-live="polite" className={'mt-1 text-sm '+(invalid ? 'text-destructive' : 'text-muted-foreground')}>
              {confirm ? (match === null ? 'Enter the same password again.' : match ? 'Passwords match.' : 'Passwords do not match.') : 'Use at least 8 characters. No other requirements.'}
            </p>
          </div>;
        })}
      </> : null}
      {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm leading-6">
        {error === 'navigation' ? 'Your password was updated. Refresh this page to open your dashboard.' : error === 'code' ? <>
          We couldn’t verify this code. Check the email address and use the latest code. If you already used it, <Link href="/login" className="ff-link font-semibold underline">try logging in</Link>.
        </> : <>
          We couldn’t confirm the reset. <Link href="/login" className="ff-link font-semibold underline">Try logging in with your new password</Link> before requesting another code.
        </>}
      </p>}
      {sent ? <p role="status" className="text-sm">If an account uses this email and sending is available, a code is on its way. Check spam too. Use the latest code within 10 minutes. If nothing arrives, wait a minute and try again.</p> : null}
      <button type="submit" disabled={pending || (mode === 'request' && cooldown)} className="ff-button-primary min-h-12 w-full">{pending ? 'Please wait…' : mode === 'request' ? (cooldown ? 'Wait one minute before resending' : 'Send reset code') : 'Update password'}</button>
      {mode === 'request' && sent ? <Link className="ff-link inline-flex min-h-11 items-center" href={`/reset-password?email=${encodeURIComponent(email.trim().toLowerCase())}`}>I have a code — set my new password</Link> : null}
      {mode === 'reset' ? <button type="button" onClick={() => void requestCode()} disabled={pending || cooldown || !email} className="ff-link min-h-11">{cooldown ? 'Wait one minute before resending' : 'Send me a new code'}</button> : null}
    </form>}
    <Link href="/login" className="ff-link mt-4 inline-flex min-h-11 items-center">Back to log in</Link>
  </div>;
}
