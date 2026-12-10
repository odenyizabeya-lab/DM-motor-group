# TikTok App Review — Paste-Ready Submission Package

**App:** DM Motor Group
**Website:** https://dmmotorgroup.com
**Redirect URI:** https://dmmotorgroup.com/api/tiktok/callback
**Privacy Policy:** https://dmmotorgroup.com/privacy
**Terms:** https://dmmotorgroup.com/terms
**Support email:** sales@dmmotorgroup.com

---

## 1. App description (paste into "App description")

DM Motor Group (dmmotorgroup.com) is a United States automobile dealership. This app publishes the dealership's own vehicle walkaround videos to its own TikTok account, DM Motor Group. An administrator signs in through TikTok Login Kit, previews and edits the auto-generated caption (vehicle name, price, specifications, hashtags and our website link), chooses privacy, and confirms. The video is then uploaded through the Content Posting API — either to the account's drafts/inbox (Inbox mode, `video.upload` scope) or as a direct post (`video.publish` scope, private until TikTok approves public posting). Publishing runs from our server on a schedule or on demand. TikTok data (account identifier, display name, OAuth tokens) is stored only on our server, is used solely for this publishing function and basic post statistics, and is deleted immediately on disconnect or revocation. The app never posts on behalf of any account other than the dealership's own authorized account.

## 2. Products to enable in the TikTok developer app

- **Login Kit** — admin sign-in / account authorization (gives open_id + display name).
- **Content Posting API** — video upload (Inbox) and Direct Post.

## 3. Permissions requested — and why each is needed

| Permission | Why this app needs it |
|---|---|
| `user.info.basic` | Identify the connected DM Motor Group account (display name/open ID) in our admin dashboard. |
| `video.upload` | Upload vehicle videos to the authorized account's drafts/inbox for review and posting in the TikTok app (Inbox mode). |
| `video.publish` | Direct Post of the dealership's own vehicle videos after admin preview/edit/confirmation. Until this app is audited, TikTok restricts these posts to private (SELF_ONLY); the admin UI states this and never requests public visibility while unaudited. |
| `video.list` | Read back public statistics (views, likes, comments, shares) for our own published videos in the admin dashboard. |

No other TikTok data is collected. No user data is sold or shared. Tokens are stored server-side only (service-role storage), refreshed server-side, and are never exposed to browsers.

## 4. How each feature works (for the reviewer)

1. **Connect:** Admin → TikTok Automation → Connect TikTok Account → TikTok consent screen (scopes above) → Allow. Our server exchanges the code, stores access/refresh tokens server-side, and shows the connected account's display name.
2. **Prepare:** The system builds a caption from the listing record (vehicle name/year, price, key specifications, website link, international-market hashtags). The admin previews and can edit the caption; publishing never happens without an explicit confirm click.
3. **Publish (Inbox mode):** `POST /v2/post/publish/inbox/video/init/` with `source_info.source = FILE_UPLOAD`, then chunked PUT of the video file to the returned `upload_url`. The video arrives in the account's TikTok drafts/inbox for the creator to review and post in-app.
4. **Publish (Direct mode):** `POST /v2/post/publish/video/init/` with `post_info` (edited caption, privacy level validated against `creator_info` options) + FILE_UPLOAD, chunked PUT, then status polling via `/v2/post/publish/status/fetch/` (Processing → Published/Failed shown in Admin).
5. **Schedule:** A Cloudflare cron worker calls our internal tick every 30 minutes; the site decides whether the configured local publish time has arrived (timezone-aware), then publishes the next eligible vehicle.
6. **Disconnect:** Admin → Disconnect deletes stored tokens immediately. Users can also revoke the app in TikTok → Settings → Security → Apps.

## 5. Demonstration workflow (what the reviewer will do)

1. Open https://dmmotorgroup.com/admin → TikTok Automation → status shows **Not connected**.
2. Paste the app's **Client Key** and **Client Secret** into the credentials fields → **Save** (reviewer copy provided separately / test credentials on request).
3. Click **Connect TikTok Account** → TikTok consent screen listing the four scopes → sign in with the test account provided → **Allow**.
4. Back in Admin: **Connected** appears with the account display name and token validity.
5. **Publishing controls → Preview caption**: the generated caption for a real vehicle appears (includes https://dmmotorgroup.com). Edit a word, then click **Publish to TikTok with this caption**.
6. Publishing history shows the vehicle **Uploaded** with its publish ID and "Website link ✓ Included". In Direct mode the status advances Processing → Published on refresh.
7. Open the TikTok account (Inbox mode): the draft video is present in drafts/inbox, ready to post.
8. **Disconnect TikTok** → status returns to Not connected; tokens are deleted server-side.

## 6. Recording guide for the demo video (3–4 minutes, phone or desktop screen capture)

| Shot | Show | Say (voiceover or captions) |
|---|---|---|
| 0:00 | DM Motor Group website + a vehicle page video playing | "This is DM Motor Group, a US dealership. Every car is presented with its own walkaround video." |
| 0:20 | Admin → TikTok Automation (Not connected) | "Our marketing admin connects our own TikTok account once, through TikTok's official consent screen." |
| 0:40 | Connect → TikTok consent (scopes visible) → Allow | "The admin authorizes exactly the scopes the app needs — nothing more." |
| 1:00 | Connected status + display name; token expiry shown | "Tokens stay on our server and refresh automatically; nothing secret reaches the browser." |
| 1:20 | Preview caption for a real vehicle; edit one line | "Every caption is previewed and editable. Our website link is verified before anything can publish." |
| 1:50 | Publish → history row appears (Uploaded, publish ID) | "The system uploads via TikTok's Content Posting API — chunked, resumable." |
| 2:20 | Phone: TikTok app → Inbox/drafts shows the vehicle video | "In Inbox mode the draft lands here — the creator reviews and posts it natively." |
| 2:50 | Disconnect → status Not connected | "Disconnecting deletes the stored tokens immediately." |
| 3:10 | Privacy Policy page (TikTok section) + Terms | "Our data practices for TikTok are disclosed publicly here." |

## 7. Submission checklist

- ☑ Redirect URI registered: `https://dmmotorgroup.com/api/tiktok/callback`
- ☑ JavaScript origin registered: `https://dmmotorgroup.com`
- ☑ Privacy Policy live and includes the TikTok section: https://dmmotorgroup.com/privacy
- ☑ Terms live (social media publishing section): https://dmmotorgroup.com/terms
- ☑ Products enabled: Login Kit + Content Posting API
- ☑ Scopes requested only as justified in §3
- ☑ App icon, category (Automotive), support email set in the app record
- ☑ PULL_FROM_URL domain verification: **not used** — this integration uploads files directly (FILE_UPLOAD), so no URL-prefix verification is required
- ☑ Secure token handling verified: secrets/tokens server-side only, OAuth state validated, refresh rotation handled
- ☑ Before audit approval: Direct Posts are SELF_ONLY (private) by TikTok's rules; the admin UI states this and offers Inbox drafts as the working workflow
- ☐ Record the demo video per §6 and attach it to the review
- ☐ Submit for review; after approval set "App audited by TikTok?" = Yes in Admin → TikTok Automation to unlock Public privacy in Direct mode

## 8. Known limitations (stated honestly to reviewers)

- While unaudited, Direct Posts are forced by TikTok to private (SELF_ONLY) and posting accounts must be private; Inbox drafts are unaffected.
- Per-country audience breakdowns require TikTok Research API approval and are not claimed; the dashboard shows totals TikTok reports for our own videos.
- Links inside TikTok captions are plain text (not clickable); the website address is included as text and in the account bio link.
