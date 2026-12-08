// A profile's name; hovering shows its code, clicking copies the code (to share it).
import { useState } from 'react';
import { navigate, useT } from '../app/context';
import { play } from '../sound/sound';
import { formatCode } from './profile';

export async function copyText(s: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(s);
    return true;
  } catch {
    // older WebViews: fall back to a temporary text field
    const ta = document.createElement('textarea');
    ta.value = s;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

export function ProfileBadge({ name, code, own }: { name: string; code: string; own?: boolean }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  // own profile without a name yet: a quiet way to Settings
  if (own && (!name || !code)) {
    return (
      <button className="profile-badge empty" onClick={() => (play('tap'), navigate({ name: 'settings' }))} title={t('profileSetHint')}>
        <ProfileIcon />
        <span>{t('profileSet')}</span>
      </button>
    );
  }
  const copy = () =>
    void copyText(code).then((ok) => {
      if (!ok) return;
      play('tap');
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    });
  return (
    <button className={'profile-badge' + (copied ? ' copied' : '')} onClick={copy} aria-label={`${name} · ${formatCode(code)}`}>
      <ProfileIcon />
      <span className="pb-name">{name || formatCode(code)}</span>
      <span className="pb-tip" role="tooltip">
        {copied ? t('copied') : <>{t('profileCode')}: <b>{formatCode(code)}</b> · {t('clickToCopy')}</>}
      </span>
    </button>
  );
}

export function ProfileIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <circle cx="12" cy="8.5" r="3.8" />
      <path d="M4.5 20c1.2-3.8 4.1-5.6 7.5-5.6s6.3 1.8 7.5 5.6" strokeLinecap="round" />
    </svg>
  );
}

export function SocialIcon() {
  return (
    <svg width="16" height="15" viewBox="0 0 26 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <circle cx="9" cy="8.5" r="3.4" />
      <path d="M2.5 19.5c1-3.3 3.6-5 6.5-5s5.5 1.7 6.5 5" strokeLinecap="round" />
      <circle cx="18" cy="7.5" r="2.8" />
      <path d="M17 13.3c2.9-.3 5.3 1.2 6.3 4.4" strokeLinecap="round" />
    </svg>
  );
}

export function TravelIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z" />
      <circle cx="12" cy="10" r="2.3" />
    </svg>
  );
}
