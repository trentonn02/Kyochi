// Firebase connection (loaded on demand — people who never sign in never download it).
// The web config below is public by design: it only identifies the project. Access to data is
// controlled by the Firestore security rules (each signed-in user can read/write only users/{uid}/…).
import { initializeApp, type FirebaseApp } from 'firebase/app';
import { browserLocalPersistence, browserPopupRedirectResolver, indexedDBLocalPersistence, initializeAuth, type Auth } from 'firebase/auth';
import { initializeFirestore, type Firestore } from 'firebase/firestore';
import { isDesktop } from '../desktop/desktop';

export const firebaseConfig = {
  apiKey: 'AIzaSyBiHNWYTm6CowAziIpfA8YjWiMVE8OgENo',
  authDomain: 'kyouchi.firebaseapp.com',
  projectId: 'kyouchi',
  storageBucket: 'kyouchi.firebasestorage.app',
  messagingSenderId: '498707889982',
  appId: '1:498707889982:web:d69720b48323287334366f',
};

let inst: { app: FirebaseApp; auth: Auth; fs: Firestore } | null = null;

export function fb() {
  if (!inst) {
    const app = initializeApp(firebaseConfig);
    // the desktop app signs in through the system browser (see desktopAuth.ts), so it needs no popup support
    const auth = initializeAuth(app, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence],
      ...(isDesktop ? {} : { popupRedirectResolver: browserPopupRedirectResolver }),
    });
    const fs = initializeFirestore(app, { ignoreUndefinedProperties: true });
    inst = { app, auth, fs };
  }
  return inst;
}
