/**
 * Browser half of "Sign in with Google / Apple".
 *
 * Each function opens the provider's popup and resolves with a credential the
 * backend verifies at POST /api/auth/oauth. Client ids come from
 * VITE_GOOGLE_CLIENT_ID and VITE_APPLE_CLIENT_ID.
 */

const GOOGLE_CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim()
const APPLE_CLIENT_ID = (import.meta.env.VITE_APPLE_CLIENT_ID || '').trim()

export const socialAuthConfigured = { google: !!GOOGLE_CLIENT_ID, apple: !!APPLE_CLIENT_ID }

const scripts = new Map<string, Promise<void>>()
function loadScript(src: string): Promise<void> {
  if (!scripts.has(src)) {
    scripts.set(
      src,
      new Promise((resolve, reject) => {
        const el = document.createElement('script')
        el.src = src
        el.async = true
        el.onload = () => resolve()
        el.onerror = () => {
          scripts.delete(src)
          reject(new Error('Could not load the sign-in service. Check your connection and try again.'))
        }
        document.head.appendChild(el)
      })
    )
  }
  return scripts.get(src)!
}

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    google?: any
    AppleID?: any
  }
}

/** Opens Google's popup; resolves with an OAuth access token. */
export async function getGoogleCredential(): Promise<{ credential: string; fullName?: string }> {
  if (!GOOGLE_CLIENT_ID) throw new Error('Google sign-in is not set up yet.')
  await loadScript('https://accounts.google.com/gsi/client')
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: 'openid email profile',
      callback: (resp: { access_token?: string; error?: string; error_description?: string }) => {
        if (resp.access_token) resolve({ credential: resp.access_token })
        else reject(new Error(resp.error_description || 'Google sign-in was cancelled.'))
      },
      error_callback: (err: { type?: string }) =>
        reject(new Error(err?.type === 'popup_closed' ? 'Google sign-in was cancelled.' : 'Google sign-in failed.')),
    })
    client.requestAccessToken({ prompt: 'select_account' })
  })
}

/** Opens Apple's popup; resolves with an id_token (and the name, on first sign-in only). */
export async function getAppleCredential(): Promise<{ credential: string; fullName?: string }> {
  if (!APPLE_CLIENT_ID) throw new Error('Apple sign-in is not set up yet.')
  await loadScript('https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js')
  window.AppleID.auth.init({
    clientId: APPLE_CLIENT_ID,
    scope: 'name email',
    redirectURI: `${window.location.origin}/login`,
    usePopup: true,
  })
  try {
    const res = await window.AppleID.auth.signIn()
    const name = res?.user?.name
    return {
      credential: res.authorization.id_token,
      fullName: name ? [name.firstName, name.lastName].filter(Boolean).join(' ') : undefined,
    }
  } catch (err: any) {
    throw new Error(err?.error === 'popup_closed_by_user' ? 'Apple sign-in was cancelled.' : 'Apple sign-in failed.')
  }
}
