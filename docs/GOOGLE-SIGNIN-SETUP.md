# Google Sign-In — Setup Guide

**Status:** fully implemented. The button appears on Login/Register **only after** a valid Client ID is saved in Admin. Until then email/password login works exactly as before.

## How it works (secure by design)
1. Customer taps **Continue with Google** → Google Identity Services shows Google's own secure account picker.
2. The browser receives a short-lived Google **ID token** (no password, no secret ever touches the browser).
3. Our server sends that token to Google's `tokeninfo` endpoint and verifies: audience = our Client ID, issuer, expiry, and `email_verified = true`.
4. Verified email matches an existing account → signed in to that same account (no duplicate). No match → a customer account is created automatically with the Google name and profile picture.
5. A normal DM Motor Group session is issued — same as email/password login. Logout clears it (and disables Google auto-select).

**No Client Secret is needed or stored** for this flow — the Client ID is public information, and verification happens server-side against Google itself.

## One-time configuration (about 3 minutes)
1. Go to **console.cloud.google.com** → sign in with the business Google account.
2. **APIs & Services → Credentials → Create credentials → OAuth client ID**.
3. Application type: **Web application**. Name: `DM Motor Group website`.
4. **Authorized JavaScript origins** → Add URI:
   - `https://dmmotorgroup.com`
   - (optional, local testing only) `http://localhost:3100`
5. **Authorized redirect URIs:** none needed for this sign-in button flow.
6. Click **Create**, copy the **Client ID** (ends with `.apps.googleusercontent.com`).
7. In the DM Motor Group admin: **System & Settings → AI API Settings → Google Sign-In** → paste the Client ID → **Save**.

The "Continue with Google" button then appears on the Sign-in and Create-account pages immediately — no redeploy needed.

## Notes
- Removing the Client ID in the same admin panel disables the button instantly; stored Google-linked accounts keep working with email/password only if they also set a password in Profile & Security (Google-only accounts have no password — they sign in with Google).
- Existing password accounts are linked automatically the first time the customer uses Google with the same verified email.
- Errors (cancelled picker, expired token, network) show a clear message on the sign-in page; email/password login is never affected.
