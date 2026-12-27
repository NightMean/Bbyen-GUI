# Bring Back YouTube Email Notifications!

[Homepage](https://github.com/MarcelRobitaille/bbyen)

## Why?

In August 2020, YouTube removed the feature of sending email notifications when a subscriber uploads a video. Many watchers, myself included, prefer email notifications to app notifications. Here are some reasons why email notifications so great:

- Save videos for later
- Delete emails of videos you never want to watch
- Define filtering rules to automatically delete certain emails
- YouTube has been known to not always send notifications for all subscribers

This project aims to provide a replacement to YouTube's email notifications. Running this small program checks all your subscribers and sends emails with the links to new videos.

## How it works

It uses the [YouTube Data API](https://developers.google.com/youtube/v3/) to get a list of your subscriptions and uses [RSS feeds](https://support.google.com/youtube/answer/6224202?hl=en) to get each channel's recent uploads. A database tracks processed videos and email outcomes to avoid duplicate notifications. To send emails, the program connects to an email account through SMTP.

## Requirements

- [Docker](https://www.docker.com/)

or

- [node.js](https://nodejs.org/en/) >= 16 (20 recommended)
- [git](https://git-scm.com/) (used during setup to download the project)

## Installation and setup

There are two methods to run this software.
You may run it on bare metal or build and run the included Docker configuration.

### Bare metal

1. Download the source code

	```
	git clone https://github.com/MarcelRobitaille/bbyen.git
	```

1. Download packages

	```
	npm install --production
	```

1. Copy the template configuration files
	```
	cp config.example.json config.json
	cp channels.example.json channels.json
	cp secrets.example.json secrets.json
	```

1. [Perform the initial configuration](#initial-configuration)

### Docker

Run these commands from this source checkout, alongside `Dockerfile` and
`docker-compose.yml`. Compose builds the current source into `bbyen:local`.
For a new installation, create `data/`, run `docker compose up -d`, then open
port 3031 on the host and choose manual, Google API, or cookie setup. Setup
creates only missing configuration files, stores SQLite in the mounted
directory, and starts the service without restarting. Google and cookie setup
continues in Settings; the existing mode remains active until a connection is
reviewed and confirmed. Configure SMTP in dashboard Settings.

Alternatively, prepare the existing configuration templates yourself:

```sh
mkdir -p data
cp config.example.json data/config.json
cp channels.example.json data/channels.json
cp secrets.example.json data/secrets.json
```

[Configure email and channels](#initial-configuration) in `data/`. Set
`database.filename` to `/var/lib/bbyen/database.sqlite` in `data/config.json`
so SQLite and its journal stay in persistent storage. The template port is
3030, matching Compose. For whitelist mode, set `mode` to `whitelist`.

Open the dashboard on port 3031 to browse stored videos, search
channels, add or remove a manual channel, mute its emails, or request a refresh.
The dashboard resolves channel inputs before adding them, showing the known
channel name, monitoring state, and saved email preference. If the public feed
is unavailable, its name is shown as unavailable. It schedules a subscription
refresh after saving. Muting does not replay missed videos when
the channel is unmuted.
When adding a channel, use the default first-scan policy or choose to skip,
email all, or email only the newest specified number of existing videos.
Removing a manual channel preserves its video history and stores its channel
preferences in `savedChannelSettings` for use if it is added again.
Manual refresh requests use the same scheduler and quota handling as timed
refreshes; the refresh endpoint reports their most recent outcomes.
Dashboard Settings accepts separate intervals such as `6 hours` or `3 days` and
replaces the running timers after the new settings are saved.
In API mode, Settings also selects allowlist or blocklist email eligibility.
Before changing it, review and confirm the affected tracked channels; if their
eligibility changes during review, BBYEN asks for a new comparison.
An empty allowlist sends no subscription emails; an empty blocklist permits all
otherwise eligible channels. Existing lists remain separate and can be edited
per channel or imported under Subscriptions. Removing an allowlist entry retains
its channel-specific settings for later use. Manually adding a channel in API
mode adds it to local tracking and the allowlist without subscribing on YouTube. Removing
manual tracking leaves both email lists and any YouTube subscription unchanged;
the next channel refresh stops tracking a channel that is not subscribed. Switching policy requests a channel refresh without
changing YouTube subscriptions or bells. Legacy configurations retain their
existing selection until a policy is explicitly chosen.

Settings also controls the default video history window (1 to 3650 local
calendar days, including today), first-scan policy, video-detail retention,
and failure emails. Retention removes old details during video checks while
keeping processed video IDs for deduplication.
Activity history has a separate retention setting and is kept indefinitely by
default. Cleanup preserves active incidents, pending email deliveries, and
unresolved YouTube actions until they are resolved; it also keeps the latest
completed refresh for each refresh type so current status remains available.
The Activity view pages through retained incidents, refresh outcomes, cookie
bell observations, channel monitoring starts, and channel name changes from
the last 60 days.
Incidents show whether they are active or recovered. Channel-added and name
change emails are enabled by default and can be disabled independently in
Settings. A channel sync groups newly monitored channels into one email;
confirmed source switches do not generate added-channel emails. Confirmed video
emails appear in Activity from this version onward and follow activity retention
independently of video-detail retention. Confirmed dashboard imports and channel
removals also appear in Activity from this version onward. If delivery
cannot be confirmed, Activity marks it uncertain and does not retry it.
Settings can export a versioned JSON file of channel lists and preferences.
It excludes credentials, videos, and incidents; `null` lists represent lists
that were absent, which differs from an explicitly empty list in legacy setups.
Settings also previews subscription imports, including additions, conflicts,
and invalid entries. Partial imports require confirmation; if channel data
changes after a preview, make a new preview before applying it. Import does not
subscribe to channels or change YouTube bell settings.
If an import reports that its outcome needs review, the service reloads the
channel file and requests a channel refresh. Review the resulting channel list
before retrying. A failed lock cleanup can leave `channels.json.lock`; check
that no writer is running before removing the stale lock as described below.
Dashboard Settings can save SMTP settings and write-only credentials separately.
Environment-supplied credentials take precedence and cannot be changed through
the API. Updated values are read for subsequent jobs without restarting.
The Settings test-email action records each attempt and does not retry uncertain outcomes;
the most recent 1,000 attempts are retained.
The shared channel resolver accepts YouTube HTTPS URLs, handles and validated
YouTube feed URLs; it refuses redirects to other hosts.
The channel list supports status and name filters; video history supports
pagination and date, channel and title filters. Set
`BBYEN_DASHBOARD_PORT` to change the listening port and update the Compose
port mapping to match. This endpoint has no login or built-in HTTPS; configure
network access and any HTTPS proxy for your environment.
For a dashboard server error, copy its reference and search the container logs
for that reference. The log includes the route and HTTP status, not credentials
or request contents. Container log retention is controlled by Docker/Portainer.
Video search also suggests matching tracked channels; selecting one filters the
video list to that channel. Video results support list and grid layouts and
estimate watch time at the
selected playback speed, with a count of videos whose duration is unknown.
The type filter distinguishes detected livestreams from unclassified videos;
RSS alone cannot reliably identify Shorts or ordinary video categories.

For youtube mode, also put `google-credentials.json` in `data/`, then run:

```sh
docker compose build
docker compose run --rm --service-ports bbyen npm run login
```

Compose mounts the whole `data/` directory at `CONFIG_DIR=/var/lib/bbyen`.
Individual JSON file mounts cannot support atomic replacement and must be
removed when migrating an older deployment. Stop the old container, copy its
configuration, secrets, token, channels, and existing SQLite database into
`data/`, update `database.filename` as above, and recreate it with this Compose
file. Keep the old files until the new container is verified. Runtime data is
excluded from Git and the Docker build context.

Settings and `/api/health` show the package version and, when supplied at
image build time, the source revision. To label an image, run
`docker compose build --build-arg BBYEN_BUILD_REVISION=<commit>` from `bbyen/`,
using 7–40 lowercase hexadecimal commit characters. Append `-dirty` when the
build includes uncommitted changes. Portainer builds can set the
`BBYEN_BUILD_REVISION` stack variable to the same value. Builds without it report an
unknown revision rather than guessing from the running checkout.
The top-bar connection control shows the selected cookie profile or the last
verified API profile name and opens Settings. It shows a generic API label
until an older installation's account has been verified.

## Initial Configuration

After installing the software using either the bare metal or Docker method,
configure email and channel settings. Google API credentials are required only
in youtube mode. For Docker, use the files in `data/` described above.

1. Populate the configuration files

	The configuration is split across three files:

	- **`config.json`** — general settings. Update `email.host`,
	  `email.sendingContact`, and `email.destination` (the address where videos
	  are sent). Optionally change `timers.subscriptions` and `timers.videos` to
	  configure how often subscriptions are updated and videos are checked.
	  `notifyOnFirstScan` controls whether a newly added channel's existing
	  videos are emailed on the first scan. The example sets it to `false` so
	  they are recorded silently; set it to `true` to email the initial backlog.
	  Older configurations that omit the setting retain the previous `true`
	  default. `mode` selects how channels are discovered — see
	  [Operating modes](#operating-modes). Run only one service instance against
	  a database: on service startup,
	  interrupted email attempts are marked delivery-uncertain and are not resent
	  automatically. An explicit SMTP rejection is recorded as failed.
	  For a newest-N initial backlog, add
	  `"initialBacklog": { "mode": "newest", "count": 3 }` to `config.json`.
	  Modes `all` and `none` use `{ "mode": "all" }` or `{ "mode": "none" }`.
	  This policy overrides the global `notifyOnFirstScan` value. A channel's
	  `initialBacklog` overrides both global settings; a channel's legacy
	  `notifyOnFirstScan` overrides the global policy. The first successful feed
	  determines the initial set, even if video processing needs a retry.
	  Video details and outcomes are retained indefinitely unless
	  `"videoRetentionDays"` is set to a positive integer in `config.json`.
	  Each video check removes details observed before that many days ago;
	  `null` also means unlimited. Processed video IDs remain for deduplication,
	  and in-flight email attempts are not removed by retention.

	- **`secrets.json`** — email credentials (`email.auth.user` and
	  `email.auth.pass`). Alternatively, set the environment variables
	  `BBYEN_EMAIL_USER` and `BBYEN_EMAIL_PASS`, which take precedence over the
	  file. If both env vars are set, `secrets.json` is not required.
	  Existing inline `config.json` credentials remain supported as a fallback;
	  separate secrets and environment variables take precedence.

	- **`channels.json`** — the channel whitelist / blacklist. See
	  [Channel Whitelist and Blacklist](#channel-whitelist-and-blacklist).

1. Set up Google API credentials

	The credentials have to be made on your personal account. This is the source of your subscriptions.

	1. Go to https://console.developers.google.com and create a new project

	1. Go to https://console.developers.google.com/apis/credentials and create OAuth 2.0 Client credentials

		1. Click "Create Credentials" and then "OAuth client ID"
		![Create Credentials Options](./docs/oauth_create_credentials.png)

		1. Select "Desktop app" for "Application type"
		![Create Credentials Application Type](./docs/oauth_application_type.png)

		1. Click "Create"

	1. Click the download button next to the new OAuth 2.0 Client ID.
	Download the credentials JSON file and save it as `google-credentials.json` in the folder where you downloaded the project.
	![OAuth Credentials Download](./docs/oauth_download.png)

	1. Go to https://console.developers.google.com/apis/library, search for and click "YouTube Data API v3", and enable this api.

## Running

### Bare Metal

```
npm start
```

### Docker
```
docker compose up -d --build
```

## Operating modes

Run `npm run setup` to choose how the app discovers channels; it writes `mode`
to `config.json`.

- **youtube** (default) — logs into your Google account (OAuth), auto-detects
  your subscriptions, and fetches full video metadata (duration, livestream
  filtering). Re-authenticate any time with `npm run login`.
- **whitelist** — no login. You list the channels yourself in `channels.json`
  using channel IDs (`UC...`), handles (`@name`), or channel URLs. On startup,
  any URLs or handles are automatically resolved to canonical 24-character IDs
  without requiring an API key. Emails omit the duration badge and do not filter
  livestreams (every new upload notifies). Good for a headless setup where you
  don't want to grant YouTube access.

## Authentication

Run `npm run setup` (or `npm run login` to re-authenticate in youtube mode).
On the first login you will authenticate the app, tying it to your Google
account (the subscriptions will come from whatever account you use):
1. A browser window should open automatically. If not, or if the system is headless, the URL will be printed in the console. Copy/paste it into a new tab.
1. Follow the instructions on this page.
1. You may have to click "Advanced" and "Got to bbyen (unsafe)". This is because the app hasn't been verified, but the server is trustworthy (you are running it).
1. After authenticating in the website, Google should automatically redirect you to your server, which will transfer the authentication code. In this case you will see a message "Authorization successful. You may now close this tab.".
If this does not work (if you see "Unable to connect"), please copy/paste the URL from the browser address bar into the console.

The existing Desktop OAuth client continues to work for reads. To grant the
additional YouTube management permission needed for unsubscribe, run
`npm run login -- --manage` using that same client and complete Google consent.
This replaces the token only after a refresh token and the requested permission
are received. The command uses a loopback callback with state and PKCE. For a
remote browser, paste the full failed localhost callback URL into the terminal
on the service host. Never share that URL with anyone else.

Normal runs (`npm start`) never launch the browser. If YouTube credentials are
missing or rejected, the service stays running, reports the failed refresh, and
retries authorization on a later scheduled run. Use `npm run login` to
re-authenticate; the service detects a replaced token on the next check without
a restart. If SMTP credentials are
missing, video checks pause rather than recording unsent videos as delivered;
subscription checks may continue. The service rereads SMTP credentials on
subsequent scheduled runs, so adding or replacing them also needs no restart.
Changes to other configuration and channel lists still require a restart.

## Failure alerts

When a backend run fails — YouTube authentication, API quota, or any other
error — the app records an incident and emails once per issue. Active incidents
are separated by source, category, and, where known, channel. Repeats are
suppressed until that issue clears and recurs. Email is gated by
`logging.emailOnError` in `config.json`.
Video API, RSS, and email delivery failures participate in this reporting.
A successful unrelated task does not reset suppression: affected tasks must
recover before a recurrence triggers another alert.
Alert emails include the operation category and, when known, the channel ID.
They omit raw exception text and stacks, which may contain credentials.
Unsent alerts are retried with backoff up to five attempts; exhausted alerts
remain in SQLite. After an interrupted alert send, a retry may repeat an email
whose acceptance was not acknowledged. Activity displays incidents and failed
reminder delivery. Settings can enable daily reminders for issues unresolved
for at least 24 hours and recovery emails; both are disabled by default. A
queued recovery email is suppressed if the same issue recurs before delivery.
A manual retry action is not yet available. API quota alerts fire once after
retries at 30 minutes, one hour, two hours, and four hours have failed.
Further retries continue at four-hour intervals without
repeating the alert. Retry state survives restart; the scheduler checks for
due retries approximately once per minute.
During video API quota backoff, RSS checks continue using available feed data.
If API authorization fails, video checks also continue through RSS for the
last saved channel list and report a partial result until authorization recovers.
Duration and livestream classification may be unavailable. On later API
recovery, the service enriches retained observations without resending their
video emails, including observations no longer present in the current feed.

The service stores refresh run times, outcomes, and bounded channel IDs in
SQLite. Runs still marked in progress when the service starts are recorded as
interrupted. Refresh history records error categories rather than raw error
messages. A dashboard view of this history is planned and is not available yet.

## Advanced Configuration

### Channel Whitelist and Blacklist

In some instances, you may want to stop receiving notifications from a list of channels (blacklist)
or only receive notifications from a list of channels (whitelist).

While the official YouTube Data API does not expose notification bell preferences, `bbyen` includes a built-in synchronizer that extracts only the channels where your bell is set to **"All"** (🔔) using session cookies.

#### Dashboard sign-in

The Docker dashboard offers **Sign in to YouTube** under Settings. Sign in in
the private browser, then select **Continue after signing in**. BBYEN closes
that browser, checks the session, and asks you to choose a YouTube profile and
review the resulting channel changes before saving it. The temporary browser
session expires after ten minutes. If YouTube later rejects the saved session,
repeat sign-in; BBYEN cannot sign in again without your participation.

An HTTP dashboard sends the remote browser's display and keystrokes across the
network without encryption, even though the browser connects to Google over
HTTPS. Use a trusted network or configure an HTTPS reverse proxy with WebSocket
upgrade support for `/cookie-browser/websockify`. The browser
runs with a separate unprivileged account and an isolated temporary profile.
The browser uses `--no-sandbox` because Docker's default restrictions prevent
Chromium's sandbox from starting; avoid browsing unrelated sites in it.
Google may reject containerized browsers; manual cookie input remains available.

#### Auto-Syncing "All" Bell Channels (`sync-channels`)

Export your session cookies from your browser (via Cookie-Editor or Netscape format) to `cookies.txt` in the `bbyen` directory.

If YouTube rejects an export while the regular browser remains signed in,
YouTube may have rotated the browser session. A separate private session worked
in a live BBYEN test. Follow the [yt-dlp YouTube cookie export guidance](https://github.com/yt-dlp/yt-dlp/wiki/Extractors#exporting-youtube-cookies):

1. Open a new private/incognito window and sign in to the YouTube account.
2. In the same tab, navigate to `https://www.youtube.com/robots.txt`.
3. Export the `youtube.com` cookies and close the private window. Your export
   extension may need permission to run in private windows.
4. Place the export in `CONFIG_DIR/cookies.txt` on the machine running BBYEN,
   or import it in dashboard Settings. Keep it private; it grants account access.

Do not reopen that private session after exporting. This may reduce rotation; it
does not guarantee how long YouTube will accept the export. If the session
expires, use the dashboard sign-in or provide a fresh export.

Cookie exports with domain metadata are restricted to YouTube cookies usable
for the InnerTube request path. A raw Cookie header has no domain metadata,
so include only cookies intended for YouTube when supplying that format.
When YouTube reports that a cookie session is logged out, profile discovery
fails as an authentication error rather than treating it as an empty account.
The dashboard's cookie connection API previews changes before confirmation and
stores a confirmed cookie in the SQLite database together with its profile and
tracking snapshot. Database backups therefore contain the session credential.
The connection API can also preview a switch to manual tracking, retaining the
currently monitored channels and deleting the stored connection and the matching
`CONFIG_DIR/cookies.txt` file. Cleanup is retried after a restart; a file changed
after preview is retained and must be removed separately before reconnecting.
Environment variables and copies or backups of cookies are not deleted.
In API mode, Settings can preview a switch to cookie tracking. Confirming it
stops API tracking and deletes the saved OAuth token; the Google client file
is retained. If the token was replaced during cleanup, it is retained and
Settings reports that cleanup needs attention. Cleanup is retried after restart.
Settings can compare the active cookie profile with an existing Google
authorization without changing either connection. The comparison uses canonical
channel IDs and refuses a result if either connection changes during the check.
In every tracking mode, Settings offers a Desktop OAuth helper for a
browser on another computer. Copy the original Desktop client credentials to
`CONFIG_DIR/google-credentials.json`, download the helper to the browser PC,
install Node.js 20 or newer there, and run the command shown in Settings. Open
the helper's Google link on that same PC. The helper receives the callback on
that PC's loopback interface and sends the single-use response to BBYEN; PKCE
protects the authorization code. The dashboard's network connection follows
your existing HTTP or HTTPS configuration. In cookie mode, the selected Google
profile must match the cookie profile, including when renewing a combined
connection. This step saves the grant but does not
switch tracking sources. In API mode the renewed grant must belong to the
previously verified API account. BBYEN records that account when switching to
API mode or when it first verifies an existing API connection. If an older
installation has no saved account identity and its old grant has already
expired, switch to manual tracking first, reconnect Google, and review the
switch back to API mode. This retains channel history and manual tracking.
In cookie mode, Settings can enable API enrichment after verifying that both
connections identify the same YouTube channel. Cookie bell states continue to
control monitoring; the API supplies video details, channel thumbnails, and
subscription dates when available. API errors and missing metadata are reported
without replacing the cookie snapshot. When API quota is exhausted, cookie
checks and RSS video checks continue while API requests back off. Switching
back to cookie-only mode deletes the saved OAuth grant, retaining history and
the Google client file. To change the cookie profile, first switch to
cookie-only mode. Switching combined mode directly to manual tracking deletes
both the cookie and the saved OAuth grant while retaining channel history.
When adding cookies in API mode, select
"Keep the Google API connection" to retain the grant and enable combined mode;
the account identities are checked before the preview and again on confirmation.
From cookie or combined mode, Settings can also review a switch to API-only
tracking. It preserves the Google grant, deletes the stored cookie and matching
legacy cookie file, and retains channel history. If the API omits subscriptions
confirmed by the cookie, the switch is refused and the previous tracking source
remains active. In API mode, Settings can also switch to manual tracking:
the currently tracked channels become the manual whitelist, the OAuth grant
is deleted, and channels excluded by the API email policy remain paused for
email. Their original channel mute preferences and API lists are retained; use
the channel's email control to resume a paused channel. API allowlist membership
is retained in saved channel settings, including inactive entries, and is
included in subscription exports. The confirmed switch
is journaled across its database and configuration files. If recovery is
pending, refreshes and edits pause while the service retries; check the service
log and preserve any external edits if recovery cannot complete. A pending
recovery is also recorded as an incident and follows the failure-email setting.
From manual mode, Settings can review a switch to API tracking after Google
authorization. Existing manual channels remain tracked, and saved API allowlist
membership is restored. The review shows any changes to their email eligibility.
YouTube can omit subscriptions from an API response, including subscriptions
that BBYEN has never seen, so review the account and channel changes carefully.
This switch also uses a recovery journal and pauses refreshes and edits while
an interrupted transition is recovered; the saved Google grant is retained.

Google may authorize a
different YouTube channel from the one selected in the browser, depending on
the account’s default channel. The app must verify the canonical channel IDs
before combining sources. See
[YouTube’s default-channel guidance](https://support.google.com/youtube/answer/6019090)
if the profiles differ.
The Videos page can show counts per local calendar day for the current filters.
Counts include all matching pages and use the observation time when a publish
time is unavailable.

In cookie and API modes, channel mute controls affect BBYEN email only; they do
not change the YouTube subscription or bell. Preferences are kept across source
switches, and unmuting does not resend videos discovered while muted.

In API mode with an explicit email policy and YouTube management permission,
the Channels page can unsubscribe on YouTube and undo a confirmed unsubscribe.
Undo restores the subscription, but the YouTube Data API cannot restore its bell
setting. If YouTube does not promptly confirm a request, review its current
state before attempting another change. These requests appear in Activity.

In cookie mode, adding a channel confirms the selected YouTube profile and
subscribes on YouTube. An optional, enabled-by-default choice also requests
the All bell after the subscription is confirmed. If the bell cannot be
confirmed, the dashboard reports the partial outcome for review. The first-scan
choice is saved before the subscription request, including if the request
later fails or cannot be confirmed. The Channels page can unsubscribe and
request available YouTube bell options; monitoring starts when All is confirmed.
Some channels do not offer a changeable
bell. The app uses the action supplied by YouTube for the selected profile and
channel, and refuses a missing or ambiguous action. If confirmation is delayed,
review the uncertain request before trying another change.
Each subscription request is checked against a fresh account snapshot before
and after the mutation. If the result is uncertain, review the current state
before allowing another attempt; a delayed request can still take effect.
Unsubscribe asks for confirmation by default. The dialog can turn off future
prompts, and Settings can restore them. After a confirmed unsubscribe,
Undo attempts to resubscribe and restore the previous bell. These are separate
YouTube requests: if either is uncertain or unavailable, the channel shows an
incomplete undo for review rather than automatically replaying it. Resolve any
uncertain subscription or bell request, check YouTube, and acknowledge the
remaining incomplete undo before retrying. Activity retention removes completed
undo records; incomplete records remain until acknowledged.

Cookie exports are snapshots of browser credentials: the service cannot export
them from the browser itself. When a stored cookie is rejected, BBYEN tries an
updated `CONFIG_DIR/cookies.txt`, verifies the same selected profile, and
replaces the stored cookie without a restart. While the connection is stale,
the service checks for an updated file approximately once per minute. Export
the browser cookies to that service-side path or replace them in Settings.

Then run:

```bash
# Preview channels with "All" notification bell
npm run sync-channels

# Save to channels.json and track bell history in SQLite
npm run sync-channels -- --save

# List all account profiles (personal & Brand Accounts)
npm run sync-channels -- --list-accounts

# Target a specific Brand Account or profile
npm run sync-channels -- --account "YourChannelName" --save
```

Bell observation records do not activate email monitoring by themselves.
History records every observed bell state, including changes from All to
Personalized or None. Saving imports All channels into the whitelist and keeps
existing entries; it does not remove manually configured channels.
An unrecognized or empty response is rejected because the current InnerTube
parser cannot distinguish an empty subscription list from a changed response.
Existing channel settings are preserved; this also means a genuinely empty
account cannot yet be confirmed by cookie sync.
Restart the service after saving channel changes so it reloads the whitelist.
`firstObservedAt` records the first local observation, not the date you
subscribed on YouTube. Existing databases with no observation timestamp use
the upgrade time; previously recorded timestamps are preserved.

Saving merges channels by ID and preserves per-channel preferences and the
blacklist. Malformed files stop the operation without being overwritten.
Normal service startup requires `channels.json`; a missing file never silently
removes channel restrictions. Setup and sync may explicitly create this file.
The service, setup, sync, and Python companion use an adjacent `.lock` file
to prevent competing edits and replace JSON files atomically. A busy editor
fails clearly; retry after it finishes. If a process crashes, the lock contains
its process ID. Verify that process has stopped before deleting the lock and
retrying. The original JSON remains usable if a write fails before replacement.
If SQLite recording fails after the whitelist was saved, sync reports that
partial result and exits unsuccessfully. Retry after correcting the database
error; whitelist merging and database upserts are safe to repeat.

You can use the keys `blacklistedChannelIds` and `whitelistedChannelIds` in `channels.json`.
These should be arrays of the channels you want to include/exclude.
For example:
```json
{
	"blacklistedChannelIds": [ "xxx", "yyy" ],
	"whitelistedChannelIds": [ "zzz" ]
}
```
In legacy API configuration, a present `whitelistedChannelIds` restricts
discovery to those channels, and `blacklistedChannelIds` excludes channels.
In manual mode, the whitelist is the channel list.

YouTube’s subscription API can omit channels even after all pages are read.
BBYEN individually verifies previously known missing channels before marking
them unsubscribed and reports a partial refresh if it detects omissions. It
cannot detect subscriptions absent from both its saved history and the API list.

In YouTube API mode, the example `config.json` sets `emailSelectionPolicy` to
`allowlist`. The service discovers and tracks subscriptions returned by the API, but
emails only allowlisted channels. The example allowlist is empty. Set the policy
to `blocklist` to email all subscriptions except those in the blacklist. The
blacklist is also a final exclusion in allowlist mode; channel muting still
applies. Excluded videos are recorded so they are not emailed later when the
policy changes. Configurations that omit `emailSelectionPolicy` retain the
legacy whitelist-based discovery behavior. Restart after changing either file.
In API mode with an explicit policy, `manualChannelIds` in `channels.json`
can contain channel IDs or per-channel setting objects to track channels that
are not account subscriptions. Manual-only channels are eligible for email
unless muted or blacklisted. If a manually tracked channel is also an account
subscription, the account email policy applies. The source state is updated
only after a complete successful account refresh.
The standalone cookie-sync command still imports All-bell channels into the
whitelist; it does not yet provide ongoing cookie-authoritative reconciliation.

#### Per-channel settings

A whitelist entry may be a plain channel ID string, or an object that carries
per-channel settings:

```json
{
	"whitelistedChannelIds": [
		"UCcUNYFu8wNDncymesUOtPrg",
		{ "id": "UCVekgNuouyp2rpGLMEoWddA", "notify": false },
		{ "id": "UCmZdjVse4X2fGwUrIT1cnog", "notifyOnFirstScan": false }
	]
}
```

- **`notify`** (default `true`) — set to `false` to *mute* a channel. Its videos
  are still tracked in the database, but no email is sent. This is useful for
  keeping a channel's history without receiving notifications.
- **`notifyOnFirstScan`** — overrides the global `notifyOnFirstScan` for this
  channel. Set to `false` to record the channel's existing videos silently when
  it is first added and only be notified about newer videos.

The channel ID is usually at the end of the URL of the channel's page.
However, sometimes this is not the true ID but some customized shorter and readable string.
In this case, you may:
- Paste the entire channel page URL into the config. Note that the next time you run the software, this will be replaced with the channel ID so this conversion only has to happen once (it uses the API so there is a small cost to this).
- Run `copy(window.ytInitialData.metadata.channelMetadataRenderer.externalId)` in the developer console. On the channel page, press F12, click "Console", and paste this command. The channel ID will get copied to your clipboard.
- You may also find the channel ID by looking in the database file.

This is admittedly a manual and complicated process.
That is because this feature is indented for advanced users.
If there is demand, I will consider a more user-friendly implementation.

Please see #6 for more information on this.

## Alternatives

It is possible to manually set up RSS feeds for each channel you are interested in. It is a very lengthy process.

1. Find the id of the channel.
1. Get the URL to the RSS feed: https://www.youtube.com/feeds/videos.xml?channel_id=<channelId\>
1. Put this URL in an RSS reader (such as [blogtrottr.com](https://blogtrottr.com))

Here are some advantages of BBYEN over manually configuring RSS feeds:

- No ads.
- You don't have to manually go through all your subscriptions. It will automatically find all subscriptions you have notifications for.
- It will automatically detect new subscriptions and unsubscriptions.

## Contributing

Pull requests welcome.

## Support this project

<p align="center"><sub><sub>
  <a href="https://github.com/sponsors/NightMean"><img src="https://raw.githubusercontent.com/NightMean/NightMean/main/assets/sponsors/sponsor-github.png" width="184" height="37" alt="Sponsor NightMean on GitHub"></a>
  <a href="https://www.buymeacoffee.com/nightmean"><img src="https://raw.githubusercontent.com/NightMean/NightMean/main/assets/sponsors/sponsor-buy-me-a-coffee.png" width="132" height="37" alt="Buy me a coffee"></a>
  <a href="https://ko-fi.com/nightmean"><img src="https://raw.githubusercontent.com/NightMean/NightMean/main/assets/sponsors/sponsor-ko-fi.png" width="184" height="37" alt="Support me on Ko-fi"></a>
</sub></sub></p>

To thank the original author, [Marcel Robitaille](https://github.com/MarcelRobitaille), use [PayPal](https://www.paypal.com/donate/?hosted_button_id=RU2HM3LYLQG34).

## Development

Run the Node regression suite with `npm test -- --run`, then `npm run typecheck`
and `npm run lint`. The Python companion tests use temporary files and require
Python 3 with `requests` installed:

```sh
python -B -m unittest discover -s tools -p 'test_*.py'
```

The companion accepts string and object channel entries, preserving settings
when adding or removing other channels. Set `BBYEN_CHANNELS` to choose its
`channels.json` path, including a file that does not exist yet.

### Docker

Building the docker image:
```
sudo docker build . -t marcel/bbyen
```

I had to use `--network host` to have `npm install` work correctly without timing out:
```
sudo docker build . -t marcel/bbyen --network host
```
