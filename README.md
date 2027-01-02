# Mahlkönig WebSocket grinders — Decaid plugin

[![CI](https://github.com/MaxRink/decaid-e64ws-plugin/actions/workflows/ci.yml/badge.svg)](https://github.com/MaxRink/decaid-e64ws-plugin/actions/workflows/ci.yml)

**Start here:** [illustrated setup](docs/SETUP.md) · [certificate trust](docs/CERTIFICATE_TRUST.md) · [troubleshooting](docs/TROUBLESHOOTING.md) · [grinder control](docs/DEBUG_MODE.md) · [testing without hardware](#development-and-tests) · [real-VM test](docs/VM_TESTING.md)

**Tested today:** E64 WS, on a real unit. **Expected, untested:** E64 TS and the
NG2 GbS models (E65T, E65W, E80T, E80W GbS); every other model in
[Compatible grinders](#compatible-grinders) is not compatible.

External `type: grinder` plugin for Mahlkönig grinders exposing the local WebSocket
protocol. It is read-only by default; optional control needs a grinder running
an owner-enabled development image (see [Grinder control](#grinder-control)). It is based on the closed Decaid #848 implementation and
uses the current runtime-v2 Grinder contract.

The plugin registers an independent Grinder device for each configured instance. It
publishes the generic Grinder state (`idle`, `grinding`, `error`, or
`unknown`) and a read-only setting observation; an allowlisted subset of the
vendor `RequestDriverState`, `RequestDriverConfig` and `RequestNachineInfo`
replies is available through the diagnostics surface. Without `AllowControl`
there are no motor, grind-setting, RPM, calibration or GBS writes. Configure `InstancesJson` and secure `TokensJson` in the plugin
settings. For automatic token minting, also set `MintTokens` to `true` and put
the current Owner password in the secure `PasswordsJson`; `TokensJson` entries
may then be empty. The gated `AllowNoPasswordWorkaround` setting can use the
documented FW-01 SELECT-only login construction when no Owner password is set.
`pollMs` defaults to 1000 and may be set to 0 to disable polling. `scheme`
defaults to `wss`; an explicit `"ws"` keeps working for simulators, tunnels and
trusted networks. `host` must be a loopback, RFC 1918, link-local (IPv4
`169.254/16`, IPv6 `fe80::/10`), IPv6 ULA (`fc00::/7`) or `.local` address;
other hosts are rejected so a token or password is never sent off the LAN.

Secure `TokensJson` and `PasswordsJson` entries carry the host they were saved
for: `{"one":{"host":"192.168.200.103","token":"<token>"}}` and
`{"one":{"host":"192.168.200.103","password":"<owner-password>"}}`. The
plugin refuses to load while an entry's `host` differs from the instance
`host` in the ordinary `InstancesJson`, so changing the instance host cannot
redirect a stored secret. After moving an instance, re-enter its secure
entries for the new host. Plain-string entries from 0.4.1 and earlier must be
re-saved in this form.

The setting comes only from a `RequestDriverStateResult` containing a
nonnegative safe-integer `ddValueDum` and an explicit `ddSensorFailed: false`.
It is published as the value the grinder shows on its own display: `ddValueDum`
is in deci-micrometres (0.1 µm), and the HMI converts it to whole micrometres
with `AbstractAgsaDdSensor::ddValueUm()` in `libNgxUi.so` V01.16-24, which
computes `(ddValueDum + 5) / 10` with integer division, rounding halves up.
`827` is therefore published as the bare string `"83"` (82.7 µm), matching the
display on a live unit; `825` gives `"83"` and `824` gives `"82"`. The research
notes record the unit (`Dum` = deci-micrometres, `500 Dum = 50.0 µm`, and the
database migration from 1 µm to 0.1 µm resolution). The HMI's separate
`QmlHelpers::roundToMicrometers` helper truncates instead; it is not what the
grinder displays for this value. The number is the grinder's dial reading, not a
particle size, recipe target or calibrated burr gap, and Streamline's Follow
Grinder reads it as a plain integer. The raw `ddValueDum` stays available in
the diagnostics state view. Missing or invalid values clear the observation on
the next state response. Each reading expires after five seconds, including with polling
disabled; diagnostics retain their labelled last-known copy. A successful new
state read refreshes that window independently for each instance. Configuration
reads do not refresh it.

Native `grindState` takes precedence over legacy `state`/`status`/`mode` aliases;
unrecognized state values remain `unknown`, and `grindFailure: true` reports
`error`. No grinder RPM observation is declared: cooling-fan tachometer values
are not grinder motor RPM. The field mapping is based on static protocol
evidence, QEMU fixtures and a 2026-11-18 physical read pass. That pass reached
an `E64 WS` (`V01.16 build #24`, `custom`), confirmed the HTTPS/WSS transport,
the static TLS certificate and the WSS token gate, and used a normal read-only
token to capture `RequestDriverState`, `RequestDriverConfig` and
`RequestNachineInfo`. The live state returned `ddValueDum=854`,
`grindState=idle`, `overshootWeightGr=0.53696`, both fan tachos `0` and NTC2
absent. The shipped plugin was also run against the live unit through a Node
WebSocket harness and published `{"state":"idle","observedSetting":"854
ddValueDum"}` (the pre-0.4.4 format; now `"85"`); diagnostics `machineInfo` and `config` returned HTTP 200.
Calibration/units and any future grinder-RPM mapping remain
hardware-validation work tracked in issue #9. The live token was
single-connection, so a reconnect needs a fresh token. See
[`docs/LIVE_VALIDATION.md`](docs/LIVE_VALIDATION.md). No private research
source, firmware code, device capture or credentials are included in this
package.

`ws` is intended for a trusted network, tunnel or simulator. `wss` uses the
per-instance `certSha256` pin when set, otherwise the platform trust store; the
plugin deliberately has no self-signed certificate bypass.
The test suite includes a fake host transport, a real loopback WebSocket
fixture, and a real-QEMU integration guide (`docs/VM_TESTING.md`). The plugin
also passes the upstream Decaid host-runtime test. No physical
action or calibration validation is claimed; the 2026-11-18 pass was read-only
and ran the plugin through a WebSocket harness, not Decaid's host transport.
Multiple instances have independent sockets and protocol state, but Decaid
currently selects one connected Grinder for workflows.

## Compatible grinders

The plugin speaks the local API of Mahlkönig's STM32MP15x touch-display
platform: WSS on port 9997 (token from an Owner login on 443) and the
lighttpd/PHP REST routes on 443. Which products carry that API follows from the
published firmware (see the research repo's `docs/FLEET_FIRMWARE.md` and
`docs/FIRMWARE_DIFF_HSG_vs_NG2.md`).

| Grinder | Firmware line | Status |
|---|---|---|
| E64 WS | HSG (`HEM-HSG-HMI-S01`, tested on V01.16-24) | **Supported and tested** on a real unit. |
| E64 TS | HSG (same image; `grinderType` 6) | **Expected to work, untested.** Same firmware and API; the Decaid grinder record is still named "Mahlkönig E64 WS" and gets the E64 burr default, so rename it in Decaid. |
| E65T GbS, E65W GbS, E80T GbS, E80W GbS | NG2 (`HEM-NG2-HMI-S01`, V01.36-2; one image for all four) | **Likely to connect, untested, not supported yet.** NG2 runs the same HMI application family (`NgxUiApp`/`libNgxUi`), the same WSS :9997 server, a byte-identical PHP web root and the same static TLS key, so login, token and pinning should work. Not verified: the individual WSS commands, the Owner password check (NG2 uses its own role check with a different default), the displayed grind value (the plugin assumes the E64's `ddValueDum ÷ 10` scale), and Grind-by-Sync dosing. The plugin also labels the grinder record "E64 WS" with 64 mm burrs. |
| EK Omnia | EKX (`Hemro-EK-Omnia-Firmware`) | **Not compatible.** Same board, different application (`EkxUI`): no JSON WSS API on 9997 and no PHP web app; its only WebSocket is a file service on 9988. |
| X54, X64 SD | none published | **Not compatible.** No local network API on this platform; app/cloud only. |
| E65S GbW, E80S GbW, EK43, K30, Peak, K60, Vario and other non-networked models | none | **Not compatible.** No network interface for the plugin to use. |

The plugin's "Xenia mode" is not a Xenia integration: it lets the E64 treat
Decaid as a Xenia espresso machine for Brew-by-Sync. It does not control a
Xenia.

If you own one of the NG2 grinders, a read-only check helps: open
`https://<grinder>/rest_api/get_machine_info` in a browser (accept the certificate) and
report the `grinderTypeName` together with the plugin's diagnostics page.

## Setup

For a step-by-step walkthrough with screenshots — what you need, the exact
setting names, the token, and what to check afterwards — see
[`docs/SETUP.md`](docs/SETUP.md).

Open **Decaid > Settings > Plugins > Mahlkönig WebSocket grinders > Set up** (the plugin's
`setup` page; `ui?view=setup` is an alias for skins). A fresh install, or a
configuration that no longer validates, loads in a "needs setup" state with a
Decaid notice instead of failing, so the assistant is always reachable. It walks
through the grinder's address (local network only), trusting its certificate
(one tap for the standard E64 certificate; any other fingerprint must be
entered and confirmed twice), the Owner password with a test login (at most one
attempt every 3 s, nothing stored until you save), how Decaid and the grinder
work together, optional grinder control, and a review. Saving writes the
existing settings once through Decaid's settings route and then shows the live
status. Every setting `manifest.json` declares appears in Decaid's single plugin
settings dialog - one flat list, with no separate hidden or advanced section - so
`InstancesJson`, `TokensJson`, `PasswordsJson` and the toggles are all listed
there. The raw JSON settings are still strings you paste, and the secure ones
(`TokensJson` and `PasswordsJson` today) go to Decaid's credential store: the
settings endpoint returns only `{"isSet": true}` for them and never the values.
The no-password workaround stays available as a setting and is not offered by the
assistant. Decaid has no network search for plugins yet, so the address
is entered by hand. `GET <diagnostics>?ui=1` shows the diagnostics as a page. Without a `deviceId`
(as the plugin-level diagnostics surface opens it) a single instance is shown
directly; with several the page offers a picker, and a JSON request gets `400`
with the list of `deviceId`s.

## Grind events

When the grinder's state leaves the grind cycle (`Grind`, `GbwPostGrind` and the
manual and timed start states) the plugin records a grind event: completion time
as observed by the plugin, target and result weight, overshoot, motor run time,
the mode (`GbW`/`GbT`, when the grind states showed it) and the displayed setting. The latest 20 per instance are returned by
`GET /api/v1/plugins/mahlkoenig-e64.reaplugin/grind-events?deviceId=<deviceId>`
and appear as `grindEvents` in the default diagnostics view, with no serial
number or session ID.

With `MintTokens`, the plugin reads the grinder's own logs from
`POST /rest_api/download_machine_logs` (pinned, on `restPort`) with its own ZIP,
DEFLATE and CSV reader. From the `GrindLogs` CSV it takes the newest unused row
whose `recipe_amount` matches the observed target (±0.5 g) and whose
`grind_date_time` is within 10 minutes of the observed completion, and adds
`grindUuid`, a `log` block (grind weight, duration, displayed setting from
`grind_ddd`, success) and a `recipe` block (index, UUID, mode, type, dose,
displayed coarseness, brew time and weight). Weights are read in the firmware's
10⁻³ g encoding. This needs a Decaid host whose plugin `fetch` supports
`responseType: "base64"`; on older hosts the plugin detects that once, marks the
log `unsupported-host` and keeps `grindUuid` `null`.

Every download writes a ZIP to the grinder's `/tmp` and checkpoints its SQLite
WAL, so downloads are deliberately rare:

- after a completed grind, at most one download per 10 minutes; grinds in
  between wait for the next download and are matched together;
- otherwise one refresh per 6 hours while connected (the first one 60 s after
  connecting when none ran in the last 6 hours);
- after a failure the next attempt is the 6-hour idle refresh; a completed
  grind can bring it forward but never inside the 10-minute minimum interval;
  three failures in a row mark the log `suspended`, which stretches the next
  attempt to that same idle refresh, so one later success resets the counter
  without reconnecting;
- every log request also races a 20 s deadline, so a stalled socket cannot
  leave the status at `downloading` or skip the next scheduled attempt. On a
  real host the plugin's own `fetchTimeout` (30 s) is the backstop that releases
  a hung request; the deadline only aborts the socket where the runtime honours
  an `AbortController` signal, which the host's fetch shim does not forward.

When the Local API is enabled it is tried first; if it fails, the vendor ZIP
still gets one attempt before the download counts as a failure, and the Local
API reason is the one reported in `lastError`.

Downloads reuse the Owner session the plugin already opened to mint the
connection's WebSocket token. Only when the grinder refuses that session does
the plugin log in once more and retry. The grinder records a `LogIn` service
event for each login, so expect one per connection plus one per download whose
session had expired; the firmware's own session lifetime decides how often that
is.

`GET /api/v1/plugins/mahlkoenig-e64.reaplugin/service-log?instance=<id>` (or
`deviceId=`; optional `after=<event_id>`) returns the `ServiceLogs` rows from the
same downloads in ascending `event_id` order: `id`, `eventTypeId`, `eventType`,
`eventDateTime` and `details`. Serial numbers, IP and MAC addresses, Wi-Fi names
and passwords, session IDs, tokens, long hexadecimal IDs and email addresses are
redacted from the text. Both endpoints report the download status under `log`:
`status` (`ok`, `downloading`, `failed`, `suspended`, `unsupported-host`,
`needs-mint-tokens`, or a Local API refusal - `unauthorized`, `forbidden`),
`lastAt`, `lastAttemptAt`, `lastError`, and the Local API classification
`errorClass` (`unauthorized`, `forbidden`, `conflict`, `unprocessable`,
`rate-limited`, `unavailable` or `failed`), `retryable` and `retryAfterMs`. A
401 or 403 sets `retryable` false, so the log stops attempting until the next
connection rather than counting failures against a token that cannot work; a 429
carries the device's `Retry-After` (delta-seconds or HTTP-date, capped at one
hour) in `retryAfterMs`. An unparsable `Retry-After` is ignored rather than
guessed, and the idle refresh applies. `lastError` only ever carries the
plugin's own fixed prefixes, capped at 160 code points: device-supplied error
text is redacted like the service log, then truncated to 120 code points (never
splitting a surrogate pair), with C0, DEL and C1 controls turned into spaces and
zero-width and bidi characters dropped, before it is appended to
`local api <route>: `. Redaction is keyword-based, so a device that echoes the
owner token without a `token=`-style prefix would still have it kept - the
plugin never puts the token in the message itself, but it cannot recognise an
arbitrary echo. A rejection from a queued
download is caught, so it can neither surface as an unhandled rejection nor
leave the status at `downloading`. Everything is
held in memory only and bounded: 20 grind events and 500 service rows per
instance. The plugin persists nothing and never keeps the ZIP or the CSV.

## Grinder inventory

With `PopulateGrinderRecord` (default `"true"`) each successful connection keeps
one Decaid grinder record per instance, so stored shots name this grinder:

- The plugin looks for its own record (`extras.source` =
  `mahlkoenig-e64.reaplugin` and `extras.instanceId` = the instance id). Without
  one it adopts an existing, non-archived record whose model contains `E64` and
  that no other plugin owns; otherwise it creates `Mahlkönig E64 WS` (or the
  `E64…` type the grinder reports, never the development-image `Unknown`) with
  `64 mm flat (stock)` burrs, numeric settings and steps 1/10 in the displayed
  micrometres.
- After creation or adoption the record belongs to the user. The plugin never
  changes its model, burrs, notes, steps or archive state, and only rewrites its
  own `extras` (`source`, `instanceId`, `unit`, `deviceId`, `lastSeenAt` at most
  once a day). No serial number or network detail is stored. An archived record
  is left archived and not recreated.
- With `LinkWorkflowGrinder` (default `"true"`) the plugin sets the workflow's
  `grinderId` and `grinderModel` only when the workflow names no grinder, through
  a partial `PUT /api/v1/workflow` that leaves every other field unchanged.

`GET <diagnostics>?read=inventory` reports `status` (`created`, `adopted`,
`linked`, `archived`, `disabled` or `error`), `grinderId`, `model`, `archived`,
`workflowLink` (`linked`, `kept-existing` or `disabled`), `duplicates` (extra records this
instance owns, for example after a reload raced a creation; the oldest is used and
none is deleted) and `lastError`. The
grind-events response includes `grinderId`.

## Shot metadata

Decaid copies the active workflow into each shot when it is stored, so with
`SyncWorkflowGrinder` (default `"true"`) the plugin keeps the workflow's grinder
fields current while this grinder is the workflow's grinder (or links it when the
workflow names none and `LinkWorkflowGrinder` allows it):

- `grinderModel` and `grinderBurrs` follow the Decaid grinder record, read again
  before every write, so your edits to the record win;
- `grinderSetting` follows the grinder's display (for example `"83"`) once the
  reading has been stable for 3 s. A value the plugin did not write, such as a
  planned setting you or another plugin entered, is kept for 10 minutes unless
  the dial moves away from the reading it had when that value appeared.
  Streamline's "Follow Grinder" writes the same value, which needs no write;
- `context.extras["mahlkoenig-e64.reaplugin"]` holds `ddValueDum`,
  `displayedSetting`, `unit` and `lastGrind` (completion time, target and result
  weight, motor run time, and the mode `GbW`/`GbT` when the grind states showed
  it), updated once per completed grind. Decaid's workflow update merges
  `extras` deeply, so other plugins' keys are untouched.

Writes are partial `PUT /api/v1/workflow` calls that contain only the changed
fields. There is at most one every 3 seconds, none while the espresso machine is
pulling a shot, steaming, dispensing hot water or flushing (deferred until it is
done), and none when nothing changed, so plugins reacting to `workflowUpdated`
are not driven into a loop. With `SyncWorkflowGrinder` `"false"` the plugin only
links an empty workflow, as `LinkWorkflowGrinder` did in 0.6.

## Grind dose

`RecordGrindDose` (default `"false"`; the setup page's "Record each grind as the
shot's dose" switch) stores what the grinder actually ground with each shot. It
applies only while this grinder is the workflow's grinder:

- After a grind-by-weight grind (`GbW`) the workflow's `targetDoseWeight` becomes
  the grinder's target, through the same deferred, partial workflow write as the
  setting (so it needs `SyncWorkflowGrinder`). Only a new grind writes it: a
  dose you change afterwards is kept until the next grind. `targetYield` is not
  touched.
- When Decaid stores a shot whose workflow names this grinder and that started
  at most 5 minutes after a grind (or up to 1 minute before it, for clock skew),
  the plugin writes the shot's `annotations.actualDoseWeight` as the ground weight
  (rounded to 0.1 g) and `annotations.extras["mahlkoenig-e64.reaplugin"].grind`
  with `completedAt`, `secondsBeforeShot`, `mode`, `targetWeightGr`,
  `resultWeightGr`, `deviationGr`, `overshootWeightGr`, `portafilterWeightGr`,
  `motorRunTimeMs`, `setting` and, once the grinder log has been read, `grindUuid`,
  `grindDurationMs`, `successful`, `trigger` and `recipe`. A grind the log marks
  as failed is not used.
- `trigger` is how the grind started, as the grinder logs it: `StartButton`,
  `PortafilterSwitch` or `PortafilterDetection`. `portafilterRecognized` is true
  for `PortafilterDetection` (the grinder recognized the portafilter by its
  weight and chose the recipe linked to it), false for the others, and null when
  the grinder's log has no trigger column. `portafilterWeightGr` is the load the
  grinder weighed before grinding, which is the empty portafilter (rounded to
  0.1 g; null when the grinder reported none), so it tells your portafilters
  apart. The grinder's registered portafilter list (id, stored weight and
  tolerance) is only in its database, whose download checkpoints and
  re-permissions the database file, so the plugin does not read it.
- `recipe` is the grinder recipe the grind used: slot `index`, `uuid`, `mode`,
  `type`, `icon`, `amountGr`, `setting` (coarseness in displayed µm), brew time
  and weight, and `gbsEnabled` (Grind-by-Sync). `doseApplied` says whether the
  weighed result is within 0.5 g of the recipe dose, `settingApplied` whether
  the logged setting equals the recipe coarseness (null when the recipe sets
  none).
- The grinder log is read when a grind completes, at most every 10 minutes. When
  it arrives after the shot was stored, the plugin updates only the shot's grind
  block, so a dose you corrected in the meantime is kept.
  The shot start comes from the machine's state stream; the shot record's own
  timestamp is the fallback.

Decaid merges the update into the shot, so other annotations and other plugins'
`extras` stay. The Visualizer plugin uploads a shot 5 s after it ends and sends
later edits as updates, so Visualizer's dose is the ground weight too. The
diagnostics page's "Dose recording" row shows the last result.

## Grinder control

Control is off by default and needs `AllowControl` `"true"`, `MintTokens`, and a
grinder running a development image that its owner has enabled. The plugin
probes this once per load on a separate connection and registers start/stop and
grind-setting control only when the grinder accepts it; a locked grinder stays
read-only. `AdjustmentOwner` (`off`, `grinder` or `decaid`) decides who adjusts
the grind: `decaid` allows grind-setting writes from Decaid, while `grinder` sends
finished Decaid shots to the grinder's grind-by-sync as brew events.
`SyncBacklight` switches the grinder backlight off while the espresso machine
sleeps. `GET <diagnostics>?read=control` reports the probe result and the last
actions. Behaviour, limits and risks are described in
[docs/DEBUG_MODE.md](docs/DEBUG_MODE.md); this repository contains no unlock
instructions.

## Token acquisition

The E64 WSS listener needs a five-minute bearer token. There are three ways to
provide it:

1. **Static token (default).** Put a token in `TokensJson`:
   `{"one":{"host":"<instance host>","token":"<64-hex-token>"}}`. The live token is single-connection; supply a
   fresh one for every reconnect.
2. **Owner password (recommended).** Set `MintTokens` to `"true"` and put the
   device's current Owner password in the secure `PasswordsJson`:
   `{"one":{"host":"<instance host>","password":"<owner-password>"}}`. On each
   connect the plugin calls `POST https://<host>/rest_api/login` and uses the
   returned bearer token. The password is never logged.
3. **No-password workaround (gated).** If the device has no Owner password,
   set `MintTokens` to `"true"` and `AllowNoPasswordWorkaround` to `"true"`.
   The plugin uses the documented FW-01 SELECT-only login construction to mint
   a normal session token. This is an authentication bypass; enable it only on
   an owner-controlled device. The database is not written.

The E64 serves a self-signed certificate, so platform validation fails with
`CERTIFICATE_VERIFY_FAILED`. Set the optional per-instance `certSha256` (64 hex
characters, colons allowed) to pin it: the plugin passes it as `tlsPinSha256`
to the login `fetch()` and the `wss` transport. **The plugin sends the pin; only
a host that implements `tlsPinSha256` compares it with the SHA-256 of the leaf
certificate.** The Decaid builds inspected for this change forward only `url`,
`method`, `headers` and `body` from a plugin `fetch()` (`_performFetch` in
`plugin_manager.dart`), so they drop the option and validation falls back to the
platform store — the setup assistant detects exactly that and reports
`pin-unsupported`, and `?read=diagnostics` reports `tls.enforcedByHost`. A
connect failure is reported stage by stage on both release channels; on a build
that cannot pin, a certificate failure says so instead of naming a pin that was
never checked. Without
`certSha256` the plugin uses the host's platform trust store and does not bypass
TLS.
The E64 serves the same certificate on every unit, with its private key in the
firmware image: the pin proves "an E64 certificate", not this grinder, and is
combined with the private-host restriction above. Do not install the
certificate as a trusted root. Login always uses HTTPS on port 443, the only
E64 REST listener (HTTP 80 redirects), whatever the WebSocket `scheme`. See
[docs/CERTIFICATE_TRUST.md](docs/CERTIFICATE_TRUST.md) for pinned and
owner-LAN options, and
[docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) when a connect fails.

A clean Owner-password login was confirmed on 2026-11-18. The live unit served
`ddValueDum=854` in the first session and `817` in a later clean-token session
after the dial moved; the plugin minted a token from the password and published
`817 ddValueDum` (now published as `"82"`).

Dynamic tokens are cleared on disconnect and re-minted on the next connect.
A failed login backs off before the next attempt: 5 s, doubling per failure
up to 5 min, reset by a successful login. A connect inside the backoff window
fails with `login backoff` without contacting the grinder.
`GET <diagnostics>?read=connection` reports `connected`, `tokenSource`,
`lastMintAt`, `lastMintError`, `lastMintDiagnosis`, `diagnosis`,
`mintBackoffUntil`, `staticToken` and `mintTokens`; it never returns the token or
password. `lastMintError` is a fixed category (`login HTTP <status>` or
`login <stage>`) and never echoes device response text; `lastMintDiagnosis` is
the full sentence naming the stage, the expected value, what was observed and
one next step. Static `TokensJson` values are reused, so a static token
must be refreshed manually after a single-connection close.

A failed connect never reports a single catch-all. The stage is one of `dns`,
`refused`, `unreachable`, `timeout`, `tls`, `certificate`, `fingerprint`,
`upgrade`, `auth` or `protocol`; the message carries the host's own error text
and code after redaction, the expected value (including the pinned fingerprint
in colon form) and one next step, and the same failure appears as a
notification that the next successful connect withdraws.
[docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) maps each stage to a cause
and a remedy.

## Local API v1 (dev-mode devices)

On **dev-mode devices only** (development image where the first word of `/etc/issue` is `development`), the plugin can use the Local Owner HTTP API v1 for more efficient log retrieval. This API provides direct access to SQLite tables without requiring the vendor's ZIP download mechanism.

To enable Local API support:

1. **Deploy the Local API module** to the device using `e64root api deploy` (see [mahlkoenig-e64ws-local-research/docs/LOCAL_API.md](https://github.com/MaxRink/mahlkoenig-e64ws-local-research/blob/main/docs/LOCAL_API.md))
2. **Configure the plugin** in the Mahlkönig WebSocket grinders settings dialog (Decaid's **Plugins** settings). Both fields are declared in `manifest.json`, so both appear in that one dialog like every other declared setting:
   - `UseLocalApi` ("Use the Local API") - an ordinary enum setting, `Off` by default; set it to `On`;
   - `ApiTokensJson` ("Grinder Local API tokens") - a **secure** string setting; set it to
     `{"one":{"host":"<instance host>","token":"<local-api-token>"}}`.

`ApiTokensJson` is declared with `"secure": true`, so Decaid keeps the token in
its secret store instead of the ordinary plugin preferences: the settings
endpoint returns only `{"isSet": true}` and never the value. Like `TokensJson`
and `PasswordsJson`, each entry is bound to the host it was saved for, so
re-enter the token after changing that instance's `host`. The setup wizard does
not ask for it; the Local API token stays a settings field.

A plugin can only be configured through keys its manifest declares: the host
refuses a save for any other key ("Setting ... not defined in plugin manifest")
and drops undeclared keys on load. Declaring both keys is what makes the feature
reachable from an install - the service code alone cannot turn it on.

The Local API token is **separate** from the WSS token. The API's own route
table lists eleven read-only routes; this plugin calls exactly **two** of them:

- `POST /rest_api/grind_log` with `{"limit":5000}` - grind history with recipe
  data, matched to this plugin's grind events by `recipe_amount` and
  `grind_date_time`;
- `POST /rest_api/service_log` with `{"limit":500}` - the service/event rows
  behind the `service-log` endpoint.

The other nine - `capabilities`, `machine`, `alert_log`, `portafilters`,
`recipes`, `settings`, `config`, `file` and `ws_token` - are not called. The
plugin is **read-only**: it does not call the action layer at all. The contract
defines no route for motor, calibration, ESP, firmware, pairing, user
management, database download or any `GrinderAction`, and the plugin sends no
state-changing request through the Local API - it only reads these two logs.
Grind records and service rows are treated exactly like the ZIP path: bounded,
redacted and kept in memory only.

Both requests carry `X-E64-Local-Token` (plus the `PHPSESSID` cookie from the
vendor REST session) and are pinned with `tlsPinSha256` when `certSha256` is
set. The token is never written to a log, an error message or the diagnostics
page.

When `UseLocalApi` is enabled and a valid token is configured, the plugin will:
- read the grind and service logs through those two routes;
- fall back to the vendor's `download_machine_logs` ZIP when the Local API
  fails, before the attempt counts as a failure;
- keep using the standard WSS connection for real-time state updates.

**Security notes:**
- the Local API needs both a vendor REST session AND the owner token;
- the device is expected to redact Wi-Fi passwords, role credentials and cloud
  URLs; the plugin additionally redacts and truncates every field it keeps;
- only dev-mode devices serve the API, and only devices with the Local API
  module deployed answer it.

See [mahlkoenig-e64ws-local-research/docs/LOCAL_API.md](https://github.com/MaxRink/mahlkoenig-e64ws-local-research/blob/main/docs/LOCAL_API.md) for the full API contract.

## Xenia mode

The plugin can present the Decaid host as a local **Xenia** to the E64's stock
M2M client. The E64 calls `http://<host>/api/v2/*` on port 80, so a small
host-side sidecar (`tools/xenia_bridge.py`) forwards those routes to the plugin
endpoints. No E64 root or firmware change is involved; only the M2M host field
changes. `scripts/execute` is acknowledged but does not start a brew. Brew
ratio and script state are kept per instance; with several instances, run one
bridge per E64 with `--instance <id>`.

See [docs/XENIA_MODE.md](docs/XENIA_MODE.md).

## Installation

Version 0.8.3 declares `minDecaidVersion` in `manifest.json`: **0.9.2** in the
upstream release ZIP and **0.9.3** in the source tree and the `-fork` ZIP
(`scripts/package-plugin.py` writes the per-channel value). Upstream 0.9.2 is
the first release with the plugin `notifications` permission (#1003; the
read-only Grinder observation contract from #973 arrived in 0.9.0); 0.9.1
rejects the manifest because it has no `notifications` permission. The fork
minimum is 0.9.3 because the fork pin `a0dede24` is `v0.9.3-30` and the
fork-only `tlsPinSha256` and `responseType: base64` callbacks sit on top of
v0.9.3. Decaid 0.9.6-beta.2 is the first host that enforces `minDecaidVersion`
(upstream decaid#1476) and refuses an older host with
`This plugin requires Decaid 0.9.3 or later. You are running 0.9.2.`; older
hosts ignore the field, and an unversioned `0.0.0-dev` local build bypasses
only the comparison. Decaid 0.9.1 and earlier (including the stable 0.8.8
release) are not compatible. `certSha256` pinning needs a host with
`tlsPinSha256` support; upstream Decaid does not have it and the plugin says so.
The source-tree/`main` manifest carries the fork minimum 0.9.3; hosts on
upstream 0.9.2 should install the upstream release ZIP.

A failing login also raises a Decaid notification for that instance, withdrawn
after the next successful login. `MintTokens` and `AllowNoPasswordWorkaround`
are `"true"`/`"false"` choices, so existing values carry over. `restPort`
overrides the HTTPS login port (default 443) for tunnels and simulators.

Use Decaid's GitHub-release installer for stable installations. Each release
ships the upstream ZIP, plus a separate `-fork` ZIP for hosts that run the fork;
the tag matches the manifest version:

```bash
curl -X POST http://decaid-host:8080/api/v1/plugins/install/github-release \
  -H 'content-type: application/json' \
  -d '{"repo":"MaxRink/decaid-e64ws-plugin"}'
```

For development builds, the GitHub-branch installer tracks the public `main`
branch:

```bash
curl -X POST http://decaid-host:8080/api/v1/plugins/install/github-branch \
  -H 'content-type: application/json' \
  -d '{"repo":"MaxRink/decaid-e64ws-plugin","branch":"main"}'
```

The Decaid Plugins screen can also install the ZIP or a folder snapshot as a
local install. A folder snapshot must be a directory whose name ends in
`.reaplugin`; rename a checkout accordingly. Local installs are not tracked for
updates; the GitHub branch and release paths are the supported update-aware
choices.

The repository and release ZIP keep `manifest.json` and `plugin.js` at their
package root, as required by Decaid's plugin package resolver.

CI checks Node 22/24/26 (pull requests check Node 24 only; main and release
runs check all three) and validates the repository root, generated local ZIP,
and GitHub source archive against upstream Decaid `main` using Flutter 3.47.9,
the version Decaid's own CI pins; the Linux app smoke pins upstream
`v0.9.6-beta.2` (`36b1f74d9`) with Flutter 3.47.9, the first tagged host that
enforces `minDecaidVersion`, and the host-compatibility suite exercises the field
and its rejection message for both channel minima (0.9.2 upstream, 0.9.3 fork).

## Development and tests

Requires Node 22, 24 or 26 (CI checks Node 24 on pull requests, all three on
main and release runs) and Python 3 for the packaging tests. Run from the
repository root:

```bash
npm ci
node --check plugin.js
npm test                       # Node suite incl. docs, identity and host-capability checks
npm run check:docs             # relative links and anchors in README, CONTRIBUTING and docs/*.md
npm run package                # dist/decaid-e64ws-plugin-<version>.zip
npm run package -- --channel fork
python3 -m unittest discover -s test -p package_plugin_test.py
python3 -m unittest discover -s test -p test_xenia_bridge.py
python3 -m pip install -r requirements-dev.txt
python3 -m unittest discover -s test -p release_assets_test.py
```

HTTP contract tests use Playwright's request client from Node without launching
a browser:

```bash
npm run test:http
```

`npm run test:browser` is a compatibility alias for `npm run test:http`. The
setup-assistant browser test needs Chromium:

```bash
npx playwright install chromium   # Linux CI: add --with-deps
npm run test:ui
```

The Linux app smoke uses `scripts/run-dev-smoke.sh` against a task-owned Decaid
app and two `tools/e64-mock-server.mjs` instances; `.github/workflows/ci.yml`
owns its environment variables and isolation, and it replaces settings in that
app's storage, so do not point it at a real Decaid installation.

### Verify host behaviour against a pinned ref

What the host does - in code, tests, docs or a review - has to be checked against
a ref this repository pins in `.github/workflows/ci.yml` (`36b1f74d9`, and
`a0dede24` for the app test) or against `decentespresso/decaid` `main`, never
against whichever branch happens to be checked out. A local branch that is ahead
of `main` can carry unmerged behaviour no shipping host has: that is how the
plugin settings dialog once got documented as honouring `hidden` and `advanced`
when neither key appears anywhere in the host sources at those refs, and the
dialog in fact maps every declared setting into one flat form.
`git merge-base --is-ancestor <commit> origin/main` settles whether something you
read from a checkout ships.

## Simulator end-to-end tests

`npm run test:sim` runs the plugin against the E64 WS simulator from the
private research repository, located through `E64_SIM_ROOT` (default
`../mahlkoenig-e64ws-local-research`; `E64_SIM_PYTHON` is used first, then its
`.venv/bin/python` when present, then `python3`). Nothing from that repository
is copied here; a self-signed certificate is generated per run with `openssl`.

Check out the private research repository and install its simulator requirements
before running the suite:

```bash
git clone git@github.com:MaxRink/mahlkoenig-e64ws-local-research.git ../mahlkoenig-e64ws-local-research
python3 -m venv ../mahlkoenig-e64ws-local-research/.venv
../mahlkoenig-e64ws-local-research/.venv/bin/pip install -r ../mahlkoenig-e64ws-local-research/tools/requirements.txt
npm run test:sim
```

Set `E64_SIM_ROOT` if the checkout is elsewhere and `E64_SIM_PYTHON` to force an
interpreter (it takes precedence over `.venv/bin/python`). Without the simulator
the test fails; `E64_SIM_OPTIONAL=1` skips it instead. The suite covers:

| Area | Simulator path |
| --- | --- |
| Static token, wrong token | `ws` with `--token` |
| Owner-password minting | `/rest_api/login` over HTTPS with `restPort` and a `certSha256` pin |
| FW-01 no-password workaround | `--fw01-login` |
| WSS pinning, missing and wrong pins | `--tls-cert`, `--http-tls-cert` |
| DD and grind state | `/sim/action` `SetAgsaTargetDdValue`, `StartGrindManual`, `Stop` |
| Real 2026-11-19 grind replay | `--replay` with the sanitized capture, `/sim/replay/seek` |
| Diagnostics allowlist | simulator state, config and machine-info payloads |
| Failed-login notice and backoff | wrong password |
| Reconnect | simulator restart on the same ports |
| Xenia routes | `tools/xenia_bridge.py --instance` against the plugin |

The tests fail when the simulator is missing unless `E64_SIM_OPTIONAL=1`.
`ci/host_sim_test.dart` runs the same login, pinning and DD path inside the
Decaid host; CI's `sim-e2e` job runs both when the `RESEARCH_REPO_SSH_KEY` and
`DECAID_FORK_SSH_KEY` deploy keys are available and otherwise reports what was
skipped.

HTTP API contract checks use the repository mock fixture and Playwright's request
client. They run in Node without launching a browser and do not require E64 hardware:

```bash
npm ci
npm run test:http
```

The HTTP suite covers state publication and transition, live diagnostics, and
rejection of unsupported controls. CI runs it on Node 24 alongside the native
Node matrix. `npm run test:browser` remains a compatibility alias for `test:http`.

The host job also executes this repository's real source through QuickJS against
two loopback WebSocket peers, verifies diagnostics through the host HTTP bridge,
and runs the host's transport, permission and TLS rejection suites. The Linux
app job checks the normal installer, device APIs, error surfacing and lifecycle.
The loader's secure-settings tests and encrypted credential-store persistence
tests cover the storage boundary using synthetic credentials and temporary files.
All of these checks run without hardware. `--no-account` app smoke uses volatile
secure settings; it proves redaction and in-process reload, not secure-token
persistence across an app restart.

License: GPL-3.0-or-later; the complete text is in `LICENSE`. Protocol and
test behavior is derived from decentespresso/decaid pull request #848, with
the original Decaid attribution retained in `NOTICE`.

## Real VM test

`docs/VM_TESTING.md` describes the optional integration against the from-SWU
QEMU grinder: mint a local WSS token, run `tools/ws-bridge.py` in front of the
VM's TLS WSS, and execute `test/vm-integration.mjs` with the actual
`plugin.js`. The verified run published `{"state":"idle","observedSetting":"0"}`
after DD calibration and read live `machineInfo`/`config`
diagnostics.

## Public mock fixture

`tools/e64-mock-server.mjs` is a dependency-free WebSocket fixture for local
and CI checks. It implements the read-only request/reply contract, synthetic
query-token authentication, state changes, disconnects, and malformed
notifications:

```bash
node tools/e64-mock-server.mjs --id one --port 9997 --token token-one
curl -X POST http://127.0.0.1:9997/control \
  -H 'content-type: application/json' --data '{"state":"grinding"}'
```

The fixture is test infrastructure only, not a production E64 emulator. It
does not weaken `wss` certificate validation in the plugin. The Linux CI job
builds the pinned Decaid host, runs it under Xvfb with fresh XDG directories,
installs this public branch through the normal host installer, connects a
pair of synthetic instances and exercises the versioned `scripts/run-dev-smoke.sh`
scenario. It checks state publication, instance selection, diagnostics, unsupported
controls, token redaction, authentication failures, timeouts, malformed messages,
reconnects, settings reload and unload/re-enable. Runtime CI must pass at the
exact installed source revision before these checks count as verified evidence.

## Diagnostics and errors

The diagnostics surface accepts `GET` with the host `deviceId`. The supported
`read` values are none, `config`, `machineInfo`, `connection`, `control`,
`inventory`, `xenia`, `diagnostics` and `stages`.

`read=diagnostics` returns the bundle to attach to a bug report: plugin version,
platform, endpoint host and ports, the TLS/pin summary (expected fingerprint,
whether the host confirmed it, and the exact comparison the host performs), the
staged connect steps with timings, and the error class. It is also shown in the
`?ui=1` page. The bundle never contains a token, an Owner password, an auth
header or a certificate body. `read=stages` returns the staged log lines;
`&verbose=1` (or the `DebugLog` setting, labelled "Verbose connection
diagnostics", which is declared in the manifest so the host can save it) adds the
underlying error message and code, still redacted.
With no `read` parameter it returns last-known observations, including the
latest polled `state`, which may remain available after disconnection; there is
no separate `read=state`. Reconnecting starts a fresh observation set.
`read=config` and `read=machineInfo` require a connected instance and validate
the reply before returning it. All diagnostics, including the last-known state, contain only an
allowlist of operational fields (`plugin.js` `exposed`): serial numbers,
session ids, Wi-Fi credentials, cloud URLs and log messages are dropped, and
there is no `read=logs`. Unsupported reads return 400, unknown instances and
endpoints 404, unsupported methods 405, and disconnected, timed-out or invalid
read replies 503.

Responses include `X-E64-Observation-State` (`live`, `last-known`, or `none`).
`live` identifies a successful fresh read; cached observations are always
`last-known`, including while a session remains connected. When present,
`X-E64-Observation-Time` is the plugin receive time of the most recent valid
observation. It is not a vendor timestamp, per-field capture time, or proof
that the value was copied into shot history. Failed, malformed, and timed-out
reads do not advance it; a new session clears it until a valid observation is
received.

A failed initial connection surfaces through Decaid's native device connection
error and the REST `grinderConnectFailed` result. A malformed notification or
polling failure disconnects that instance; stale socket events cannot update a
replacement session. Configuration errors identify the invalid field without
including the token. Secure settings are returned by the host as `isSet` state,
not plaintext. Trust failures remain governed by the host's platform validation;
custom TOFU/pinning/reset support is a separate host proposal.

## Releases

Install the latest [GitHub release](https://github.com/MaxRink/decaid-e64ws-plugin/releases)
through Decaid’s plugin installer. Each release ZIP is flat, with the manifest,
runtime plugin and licence notices at its root, and carries a build-time release
channel: the upstream artefact as `decaid-e64ws-plugin-<version>.zip`, the
fork-only one as `decaid-e64ws-plugin-<version>-fork.zip`. The tag must match the
manifest version. Subsequent releases require a version bump in the manifest,
package and lockfile, which `scripts/package-plugin.py` enforces.

The tag-triggered release workflow reruns the complete repository CI and publishes
both tested archives only after all jobs pass. `npm run package` produces a
deterministic archive under `dist/`; documentation, mocks and CI fixtures remain
in the repository. CI proves synthetic software behavior, not physical hardware
or firmware compatibility. The 2026-11-18 live pass is a read-only runtime
check; see [`docs/LIVE_VALIDATION.md`](docs/LIVE_VALIDATION.md).

## Compatibility with Decaid builds

This plugin runs on **upstream Decaid**. Anything that only works on the
[`MaxRink/decaid`](https://github.com/MaxRink/decaid) fork is detected at
runtime and gated into a separate release artefact, never switched on silently.

Two facilities are fork-only, and both degrade with one sentence that names the
build which supports them instead of failing quietly:

| Feature | Upstream Decaid | `MaxRink/decaid` fork |
| --- | --- | --- |
| `certSha256` certificate pinning | Not sent. The plugin says pinning needs the fork build | Sent, and the host verifies the certificate |
| Machine-log ZIP download (`responseType: base64`) | Not requested. Logs come from the Local API only | Requested, and the ZIP is parsed |

The minimum host versions differ by channel and are declared in the manifest as
`minDecaidVersion`:

| Release channel | `minDecaidVersion` | Why |
| --- | --- | --- |
| Upstream release ZIP | `0.9.2` | First upstream release with the `notifications` permission (#1003); the Grinder observation contract (#973) shipped in 0.9.0. 0.9.1 cannot parse the manifest. |
| Fork release ZIP, source tree and GitHub branch archive | `0.9.3` | The fork pin `a0dede24` is `v0.9.3-30`; the fork-only `tlsPinSha256` and `responseType: base64` callbacks sit on top of v0.9.3. |

Decaid evaluates `minDecaidVersion` before version-dependent manifest features
from 0.9.6-beta.2 (upstream decaid#1476). Older hosts ignore it; unversioned
`0.0.0-dev` local builds bypass only the comparison.

Every other facility the plugin uses — the settings dialog, `secure` settings,
the five declared permissions, the `api` endpoints, and the host's 30-second
`fetch` timeout — is present in both. The settings dialog renders every declared
setting on every build; `hidden`, `advanced` and `valueLabels` are declared in
`manifest.json` but honoured by no build, so do not rely on them hiding
anything. A plugin *setup surface* is rendered by no build either: open the setup
page directly at
`/api/v1/plugins/mahlkoenig-e64.reaplugin/setup`, or edit the settings in
Decaid's plugin settings dialog.

The full matrix, with a `file:line` citation at a pinned ref for every row and
the rule for verifying host claims, is in
[`docs/UPSTREAM_COMPATIBILITY.md`](docs/UPSTREAM_COMPATIBILITY.md). The runtime
answer for your own host is one request away:

```bash
curl -s 'http://127.0.0.1:8080/api/v1/plugins/mahlkoenig-e64.reaplugin/e64-diagnostics?read=connection' \
  | jq .capabilities
```

## Cutting a release, per channel

Both artefacts come from this one tree. The channel is a build-time constant
(`PLUGIN_CHANNEL` in `plugin.js`) that `scripts/package-plugin.py` rewrites, so a
fork-only build is a different file rather than a hidden behaviour change.

```bash
npm ci
npm run package                          # upstream channel (the default)
npm run package -- --channel fork        # fork channel
ls dist/*.zip
# dist/decaid-e64ws-plugin-<version>.zip        <- ship to decentespresso/decaid users
# dist/decaid-e64ws-plugin-<version>-fork.zip   <- the additional, fork-only release
```

Rules for the owner:

- **Default is upstream.** A release cut with no flag carries no fork-only
  facility: it never sends `tlsPinSha256` or `responseType`, its manifest drops
  the setup-surface block no host parses, lowers `minDecaidVersion` to the
  upstream minimum 0.9.2, and its `certSha256` wording points at the fork build.
- **Fork is a separate artefact.** Only publish the `-fork` ZIP to users who run
  `MaxRink/decaid`. The two archives have different names and different
  contents, so a mistyped upload is visible rather than silent.
- **Bump the version once** in `manifest.json`, `package.json` and
  `package-lock.json`; both channels share it, so tag the release with it and
  attach the artefact you intend to ship.
- **Both channels stay on disk.** Cutting one does not delete the other.
- **Both channels are published.** The release workflow verifies the pair before
  it attaches them: entry set, manifest version, each archive's own
  `PLUGIN_CHANNEL` marker against its filename, the contents this tree produces
  for that channel, and the three documented manifest differences between the
  two (dropped `surfaces`, rewritten `certSha256` clause, channel
  `minDecaidVersion`). The check is `scripts/release_assets.py`; `test/release_assets_test.py`
  and the `upstream-channel` CI job run it, so a release cannot attach one
  artefact while claiming two.

The channel is also visible to support in the diagnostics output above
(`capabilities.channel`), so a report can be classified without guessing.
