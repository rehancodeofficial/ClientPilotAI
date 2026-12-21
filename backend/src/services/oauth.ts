/**
 * Sign in with Google and Apple.
 *
 * The browser does the provider popup and hands us a credential:
 *   - Google: an OAuth access token from Google Identity Services' token
 *     client. We ask Google's tokeninfo endpoint whether it was issued to OUR
 *     client id (so a token minted for another app is refused), then read the
 *     verified email and name.
 *   - Apple: an id_token (JWT) from Sign in with Apple JS. We verify its
 *     signature against Apple's published keys, and its issuer, audience and
 *     expiry.
 *
 * Either way we end with a provider-verified email address. That address is
 * linked to the existing ClientPilot account with the same email, or a new
 * account is created, and a normal ClientPilot session token is issued.
 */
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { supabaseAdmin } from '../lib/supabase';
import { defaultPlanFor, type AccountType } from '../lib/plans';
import { createAuthSessionToken, findUserByEmail, type CustomAuthMetadata } from './auth';

export type OAuthProvider = 'google' | 'apple';

const GOOGLE_CLIENT_ID = (process.env.GOOGLE_CLIENT_ID || '').trim();
const APPLE_CLIENT_ID = (process.env.APPLE_CLIENT_ID || '').trim();

export const oauthConfig = () => ({ google: !!GOOGLE_CLIENT_ID, apple: !!APPLE_CLIENT_ID });

function fail(message: string, code: string, status = 401): never {
  const err = new Error(message);
  (err as any).code = code;
  (err as any).status = status;
  throw err;
}

interface VerifiedIdentity {
  email: string;
  fullName: string;
}

async function verifyGoogle(accessToken: string): Promise<VerifiedIdentity> {
  if (!GOOGLE_CLIENT_ID) fail('Google sign-in is not configured on the server.', 'OAUTH_NOT_CONFIGURED', 503);

  const infoRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`);
  if (!infoRes.ok) fail('Google could not verify this sign-in. Please try again.', 'OAUTH_INVALID');
  const info = (await infoRes.json()) as Record<string, string>;

  // The token must have been issued to this app, not just to any Google app.
  if (info.aud !== GOOGLE_CLIENT_ID && info.azp !== GOOGLE_CLIENT_ID) {
    fail('This Google sign-in was not issued for ClientPilot.', 'OAUTH_AUDIENCE');
  }
  if (!info.email || String(info.email_verified) !== 'true') {
    fail('Your Google account has no verified email address.', 'OAUTH_EMAIL_UNVERIFIED');
  }

  let fullName = '';
  try {
    const profileRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (profileRes.ok) fullName = ((await profileRes.json()) as { name?: string }).name || '';
  } catch {
    // Name is optional; the email prefix is used instead.
  }

  return { email: info.email.toLowerCase(), fullName };
}

let appleKeys: { keys: (crypto.JsonWebKeyInput["key"] & { kid: string })[]; fetchedAt: number } | null = null;

async function appleKey(kid: string): Promise<crypto.KeyObject> {
  if (!appleKeys || Date.now() - appleKeys.fetchedAt > 60 * 60 * 1000 || !appleKeys.keys.some((k) => k.kid === kid)) {
    const res = await fetch('https://appleid.apple.com/auth/keys');
    if (!res.ok) fail('Could not reach Apple to verify the sign-in.', 'OAUTH_PROVIDER_DOWN', 502);
    appleKeys = { keys: ((await res.json()) as { keys: (crypto.JsonWebKeyInput["key"] & { kid: string })[] }).keys, fetchedAt: Date.now() };
  }
  const jwk = appleKeys.keys.find((k) => k.kid === kid);
  if (!jwk) fail('Apple sign-in key not recognised.', 'OAUTH_INVALID');
  return crypto.createPublicKey({ key: jwk, format: 'jwk' });
}

async function verifyApple(idToken: string, nameFromClient?: string): Promise<VerifiedIdentity> {
  if (!APPLE_CLIENT_ID) fail('Apple sign-in is not configured on the server.', 'OAUTH_NOT_CONFIGURED', 503);

  const decoded = jwt.decode(idToken, { complete: true });
  const kid = decoded && typeof decoded === 'object' ? decoded.header.kid : undefined;
  if (!kid) fail('Invalid Apple sign-in token.', 'OAUTH_INVALID');

  let claims: jwt.JwtPayload;
  try {
    claims = jwt.verify(idToken, await appleKey(kid), {
      algorithms: ['RS256'],
      issuer: 'https://appleid.apple.com',
      audience: APPLE_CLIENT_ID,
    }) as jwt.JwtPayload;
  } catch {
    fail('Apple could not verify this sign-in. Please try again.', 'OAUTH_INVALID');
  }

  const email = typeof claims.email === 'string' ? claims.email.toLowerCase() : '';
  if (!email || String(claims.email_verified) !== 'true') {
    fail('Your Apple ID did not share a verified email address.', 'OAUTH_EMAIL_UNVERIFIED');
  }
  // Apple only sends the user's name to the browser, and only on first sign-in.
  return { email, fullName: (nameFromClient || '').trim().slice(0, 100) };
}

export async function signInWithProvider({
  provider,
  credential,
  fullName,
  accountType,
}: {
  provider: OAuthProvider;
  credential: string;
  fullName?: string;
  accountType?: AccountType;
}) {
  const identity = provider === 'google' ? await verifyGoogle(credential) : await verifyApple(credential, fullName);
  const name = identity.fullName || identity.email.split('@')[0];

  let { user, profile } = await findUserByEmail(identity.email);

  if (profile?.role === 'admin') {
    // Admin accounts sign in only through the admin login with a password.
    fail('Administrator accounts must sign in at the admin login.', 'ADMIN_OAUTH_FORBIDDEN', 403);
  }

  if (user) {
    // Existing account with this email: the provider has proven ownership of the
    // address, so link and (if it was still pending) activate it.
    const customAuth = user.user_metadata?.custom_auth as CustomAuthMetadata | undefined;
    if (customAuth && customAuth.is_active === false && customAuth.email_verified) {
      fail('This account has been deactivated.', 'ACCOUNT_DISABLED', 403);
    }
    const providers = new Set<string>([...(user.user_metadata?.oauth_providers ?? []), provider]);
    await supabaseAdmin.auth.admin.updateUserById(user.id, {
      user_metadata: {
        ...user.user_metadata,
        oauth_providers: [...providers],
        custom_auth: {
          ...(customAuth ?? { password_hash: '', full_name: name, role: 'user' }),
          email_verified: true,
          is_active: true,
          otp_hash: null,
        },
      },
    });
  } else {
    const type: AccountType = accountType === 'agency' ? 'agency' : 'freelancer';
    const customAuth: CustomAuthMetadata = {
      // No password: this account signs in with the provider, or sets one via
      // "Forgot password".
      password_hash: '',
      email_verified: true,
      is_active: true,
      full_name: name,
      role: 'user',
      account_type: type,
      otp_hash: null,
      otp_consumed: true,
      welcome_email_sent: false,
    };
    const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
      email: identity.email,
      password: crypto.randomBytes(32).toString('hex'),
      email_confirm: true,
      user_metadata: { full_name: name, account_type: type, oauth_providers: [provider], custom_auth: customAuth },
    });
    if (error || !created?.user) throw new Error(error?.message || 'Could not create account');
    user = created.user;

    // The signup trigger created the profile and workspace; set the plan for the chosen account type.
    const { data: prof } = await supabaseAdmin
      .from('profiles')
      .select('id, workspace_id, full_name, email, role')
      .eq('id', user.id)
      .maybeSingle();
    profile = prof;
    const plan = defaultPlanFor(type);
    if (prof?.workspace_id && plan !== 'free') {
      await supabaseAdmin.from('workspaces').update({ plan }).eq('id', prof.workspace_id).eq('owner_id', user.id);
    }
  }

  const bannedUntil = user.banned_until ? Date.parse(user.banned_until) : NaN;
  if (Number.isFinite(bannedUntil) && bannedUntil > Date.now()) {
    const reason = (user.app_metadata?.ban_reason as string) || null;
    const err = new Error(reason ? `This account has been suspended: ${reason}` : 'This account has been suspended. Contact support if you think this is a mistake.');
    (err as any).code = 'ACCOUNT_SUSPENDED';
    (err as any).status = 403;
    throw err;
  }

  const role = profile?.role || 'user';
  const session = createAuthSessionToken({
    id: user.id,
    email: identity.email,
    role,
    fullName: profile?.full_name || name,
    workspaceId: profile?.workspace_id,
  });

  return {
    token: session.token,
    expiresIn: session.expiresIn,
    user: {
      id: user.id,
      email: identity.email,
      fullName: profile?.full_name || name,
      role,
      workspaceId: profile?.workspace_id,
    },
  };
}
