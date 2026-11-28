// Desktop app sign-in. Google sign-in popups don't work reliably inside the app's WebView, so:
//   1. the app starts a one-time listener on 127.0.0.1 (src-tauri: auth_listen) and gets its port;
//   2. it opens the web version's sign-in page in the normal browser (…/Kyouchi/?desktop-login=PORT&state=…);
//   3. that page signs in with Google and posts the Google token back to the listener (DesktopLoginPage.tsx);
//   4. the listener checks the one-time `state` value and hands the token to the app, which signs in to Firebase.
export const WEB_URL = 'https://trentonn02.github.io/Kyouchi/';

export interface DesktopTokens {
  idToken: string;
  accessToken?: string;
}

export function desktopSignIn(): { result: Promise<DesktopTokens>; cancel: () => void } {
  let cancel = () => {};
  const result = (async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    const { listen } = await import('@tauri-apps/api/event');
    const state = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    return new Promise<DesktopTokens>((resolve, reject) => {
      let done = false;
      let unlisten: (() => void) | null = null;
      const finish = (fn: () => void) => {
        if (done) return;
        done = true;
        clearTimeout(timeout);
        unlisten?.();
        void invoke('auth_stop').catch(() => {});
        fn();
      };
      const timeout = window.setTimeout(() => finish(() => reject(new Error('timeout'))), 10 * 60_000);
      cancel = () => finish(() => reject(new Error('cancelled')));
      listen<DesktopTokens>('auth-callback', (e) => finish(() => resolve(e.payload)))
        .then(async (u) => {
          unlisten = u;
          if (done) return u();
          const port = await invoke<number>('auth_listen', { state });
          const base = import.meta.env.DEV ? `${location.origin}/` : WEB_URL;
          await invoke('open_login_page', { url: `${base}?desktop-login=${port}&state=${state}` });
        })
        .catch((e) => finish(() => reject(e)));
    });
  })();
  return { result, cancel: () => cancel() };
}
