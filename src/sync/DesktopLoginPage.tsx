// Web page used by the desktop app to sign in (opened in the normal browser as ?desktop-login=PORT&state=…).
// After Google sign-in it posts the Google token to the desktop app's one-time listener on this computer
// (http://127.0.0.1:PORT) — it never goes anywhere else.
import { useState } from 'react';
import { bootSettings } from '../settings/settings';

export function DesktopLoginPage({ port, state }: { port: number; state: string }) {
  const ja = bootSettings().lang === 'ja';
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const go = async () => {
    setBusy(true);
    setErr(null);
    try {
      const [{ fb }, { GoogleAuthProvider, signInWithPopup }] = await Promise.all([import('./firebase'), import('firebase/auth')]);
      const p = new GoogleAuthProvider();
      p.setCustomParameters({ prompt: 'select_account' });
      const res = await signInWithPopup(fb().auth, p);
      const cred = GoogleAuthProvider.credentialFromResult(res);
      if (!cred?.idToken) throw new Error('No Google token');
      const f = document.createElement('form');
      f.method = 'POST';
      f.action = `http://127.0.0.1:${port}/callback`;
      for (const [k, v] of Object.entries({ state, idToken: cred.idToken, accessToken: cred.accessToken ?? '' })) {
        const i = document.createElement('input');
        i.type = 'hidden';
        i.name = k;
        i.value = v;
        f.appendChild(i);
      }
      document.body.appendChild(f);
      f.submit();
    } catch (e: any) {
      setBusy(false);
      if (e?.code !== 'auth/popup-closed-by-user' && e?.code !== 'auth/cancelled-popup-request') setErr(String(e?.message ?? e));
    }
  };

  return (
    <div className="desktop-login">
      <div className="boot-mark">郷知</div>
      <h1>{ja ? 'デスクトップアプリにサインイン' : 'Sign in to the desktop app'}</h1>
      <p className="muted">
        {ja
          ? 'Googleアカウントでサインインすると、Kyouchiデスクトップアプリに戻り、学習の記録が同期されます。'
          : 'Sign in with Google and you’ll be returned to the Kyouchi desktop app, which will then sync your progress.'}
      </p>
      <button className="btn primary" disabled={busy} onClick={() => void go()}>
        {busy ? '…' : ja ? 'Googleでサインイン' : 'Sign in with Google'}
      </button>
      {err && <p className="small danger-text">{err}</p>}
    </div>
  );
}

/** ?desktop-login=PORT&state=HEX → page props, or null for the normal app. */
export function desktopLoginParams(): { port: number; state: string } | null {
  const q = new URLSearchParams(location.search);
  const port = Number(q.get('desktop-login'));
  const state = q.get('state') ?? '';
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || !/^[0-9a-f]{32}$/.test(state)) return null;
  return { port, state };
}
