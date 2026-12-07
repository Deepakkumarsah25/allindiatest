import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";

let firebaseInitPromise = null;

async function initFirebaseAuth() {
  if (!firebaseInitPromise) {
    firebaseInitPromise = (async () => {
      const res = await fetch("/auth/firebase-config", { credentials: "same-origin" });
      const data = await res.json();
      if (!res.ok || !data.success || !data.config) {
        throw new Error(data.message || "Firebase config not available on server");
      }

      const app = initializeApp(data.config);
      const auth = getAuth(app);
      const googleProvider = new GoogleAuthProvider();
      googleProvider.setCustomParameters({ prompt: "select_account" });
      return { app, auth, googleProvider };
    })();
  }
  return firebaseInitPromise;
}

async function exchangeIdTokenWithServer(firebaseUser, redirectUrl) {
  const idToken = await firebaseUser.getIdToken(true);
  const res = await fetch("/auth/firebase-google", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({ idToken, redirect: redirectUrl || "/National-Test-Series" })
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.message || "Server verification failed");
  }
  return data.redirectUrl || "/National-Test-Series";
}

function mapFirebaseError(err) {
  const code = err?.code || "";
  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
    return "Google sign-in popup was closed. Please try again.";
  }
  if (code === "auth/operation-not-allowed") {
    return "Please enable Google Sign-In in Firebase Console -> Authentication -> Sign-in method.";
  }
  if (code === "auth/unauthorized-domain") {
    return `Add "${window.location.hostname}" to Firebase Console -> Authentication -> Settings -> Authorized domains.`;
  }
  return err?.message || "Google sign-in failed. Please try again.";
}

export async function signInWithGoogleAndVerify({ redirectUrl, onStatus } = {}) {
  const { auth, googleProvider } = await initFirebaseAuth();
  try {
    if (onStatus) onStatus("Opening Google Sign-In...");
    const result = await signInWithPopup(auth, googleProvider);
    if (onStatus) onStatus("Verifying account...");
    const targetUrl = await exchangeIdTokenWithServer(result.user, redirectUrl);
    window.location.href = targetUrl;
  } catch (err) {
    if (
      err?.code === "auth/popup-blocked" ||
      err?.code === "auth/operation-not-supported-in-this-browser"
    ) {
      if (redirectUrl) {
        sessionStorage.setItem("rid_google_redirect", redirectUrl);
      }
      await signInWithRedirect(auth, googleProvider);
      return;
    }
    throw new Error(mapFirebaseError(err));
  }
}

export async function completeGoogleRedirectIfAny({ redirectUrl, onStatus } = {}) {
  try {
    const { auth } = await initFirebaseAuth();
    const result = await getRedirectResult(auth);
    if (!result || !result.user) return false;
    if (onStatus) onStatus("Completing Google Sign-In...");
    const savedRedirect = sessionStorage.getItem("rid_google_redirect") || redirectUrl;
    sessionStorage.removeItem("rid_google_redirect");
    const targetUrl = await exchangeIdTokenWithServer(result.user, savedRedirect);
    window.location.href = targetUrl;
    return true;
  } catch (err) {
    throw new Error(mapFirebaseError(err));
  }
}

export { initFirebaseAuth };
