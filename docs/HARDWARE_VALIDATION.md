# Hardware validation — E64 TS and NG2 GbS

Status: **open; manual hardware validation is still required** and tracked in
[issue #43](https://github.com/MaxRink/decaid-e64ws-plugin/issues/43).

`manifest.json` and [README § Compatible grinders](../README.md#compatible-grinders)
currently claim only the **E64 WS** is tested on hardware. The E64 TS is
*expected to work, untested*, and the NG2 GbS models (E65T, E65W, E80T, E80W)
are *likely to connect, untested, not supported yet*. Issue #9 closed the
read-only observation **implementation**; it did not complete physical
firmware/display/calibration validation for these models. Synthetic tests in
this repository cannot close this gap.

| Model | Firmware line | Current status | Hardware check |
| --- | --- | --- | --- |
| E64 WS | HSG (`HEM-HSG-HMI-S01`, V01.16-24) | **Supported and tested** | Baseline already covered by the 2026-11-18 read-only pass ([LIVE_VALIDATION.md](LIVE_VALIDATION.md)). |
| E64 TS | HSG (same image; `grinderType` 6) | **Expected to work, untested** | Required before promoting to supported. |
| E65T GbS, E65W GbS, E80T GbS, E80W GbS | NG2 (`HEM-NG2-HMI-S01`, V01.36-2) | **Likely to connect, untested, not supported yet** | Required before promoting to supported. |

Do not change the README table, `manifest.json` description or compatibility
claims for a model until its checklist below is completed with sanitized
hardware evidence.

## Checklist per model

Record the plugin version, Decaid host build/channel, grinder model, firmware
string/build and the test date with every item.

### 1. Identity, login and pinning

- [ ] `POST/GET /rest_api/get_machine_info` returns the expected
      `grinderTypeName` and firmware version (sanitized; no serial/MAC).
- [ ] Owner login on `https://<grinder>:443/rest_api/login` mints a token with
      the Owner password; the plugin's `MintTokens` + `PasswordsJson` path works.
- [ ] Owner password role/default is documented for the model: E64 HSG uses
      the Owner role; NG2 has its own role check and a different default, which
      must be confirmed. Exercise the `AllowNoPasswordWorkaround` FW-01 path if
      the unit has no Owner password.
- [ ] TLS certificate fingerprint is recorded with
      `openssl s_client … | openssl x509 -noout -fingerprint -sha256`; the
      E64 fleet certificate and any per-unit certificate are distinguished.
      On the fork channel `certSha256` / `tlsPinSha256` is accepted and a wrong
      pin is refused; on upstream the stage report says the build cannot pin
      and the certificate failure is classified.
- [ ] Static `TokensJson` works (if used); a rotated/expired token is reported
      as `auth`/`upgrade`, not as a certificate failure.

### 2. WSS session and read-only commands

- [ ] The plugin connects to `wss://<grinder>:9997/` and stays connected long
      enough for at least one poll (`pollMs: 1000`).
- [ ] `RequestDriverState`, `RequestDriverConfig` and `RequestNachineInfo`
      return replies the plugin parses; `RequestLogMessages` behavior is
      recorded (supported or closes the socket; the plugin must tolerate both).
- [ ] Diagnostics reads `?read=state`, `?read=machineInfo`, `?read=config` and
      `?read=connection` return HTTP 200 with secrets redacted; an allowlisted
      subset is shown and no credential, serial or Wi-Fi password leaks.
- [ ] With `AllowControl` off (default), no `GrinderAction`, motor,
      grind-setting, RPM, calibration or GBS write is sent; with a locked
      (non-development) image the control probe stays locked and registers no
      control driver.
- [ ] On an owner-enabled development image (if testing control), the probe
      recognizes it and `start`/`stop`/grind setting behave as documented; do
      not use writes as a substitute for read-only validation.

### 3. Displayed grind value and units

- [ ] At several physical dial positions, record raw `ddValueDum`, the value
      the grinder's display shows and the plugin's `observedSetting`.
- [ ] Confirm the plugin's `(ddValueDum + 5) / 10` integer-division rounding
      matches the model's display (NG2 may use a different scale; the current
      assumption is E64's `ddValueDum ÷ 10`).
- [ ] Confirm `ddSensorFailed: false` is required, a failed/missing value
      clears the observation, and a reading expires after five seconds
      (including with polling disabled) while diagnostics keep the last-known
      copy.
- [ ] Confirm state mapping (`idle`, `grinding`, `error`, `unknown`), native
      `grindState` precedence and `grindFailure` behavior on real replies; no
      RPM observation is declared and none should appear.

### 4. NG2 GbS specifics

- [ ] Owner password role check/default documented and compared with HSG.
- [ ] Individual WG commands used by the plugin are verified on NG2 firmware
      (not only on the HSG E64 WS).
- [ ] Grind-by-Weight / GBS dosing fields (`ddValueDum`, dose/target fields and
      units) are verified against the NG2 display.
- [ ] Grind-by-Sync dosing (`AdjustmentOwner: grinder`) is verified: a finished
      Decaid shot produces the expected brew event, target/dose and grind
      behavior, or the limitation is recorded.
- [ ] Decaid grinder record naming/burrs: the plugin currently creates
      "Mahlkönig E64 WS" with 64 mm flat burrs; record whether the model needs
      per-grinder naming/burr defaults and document the gap.

### 5. Negative and freshness checks

- [ ] Grinder powered off/restarted: staged failure names the stage
      (DNS/refused/unreachable/timeout/TLS/certificate/fingerprint/upgrade/auth/
      protocol) and diagnostics keep last-known readings with headers.
- [ ] Multiple instances: independent sockets, state and observation expiry;
      one instance's failure does not clear another's reading.
- [ ] Settings validation: wrong host/port/password/token yields the documented
      stage without exposing the secret; `InstancesJson` host restriction holds.
- [ ] Compare behavior with `DebugLog` off and on; `?read=stages&verbose=1`
      shows the underlying error without secrets.

## Sanitized evidence to attach to issue #43

Attach the `GET …/e64-diagnostics?read=diagnostics` bundle and
`?read=connection`, `?read=config`, `?read=machineInfo`, plus the checklist
results and firmware/plugin/host versions above. These outputs are designed to
be safe to share: no token, password, auth header or certificate body.

**Never attach** a token, password, full `TokensJson`/`PasswordsJson`/
`ApiTokensJson`, certificate private key, serial number, MAC address or an
unsanitized screenshot. Redact serials/model-specific identifiers before
posting firmware dumps or screenshots.

## Promotion and scope

- Update the README compatibility table and `manifest.json` description only
  for models actually validated with the evidence above; note the date and
  firmware tested.
- Keep E64 TS and NG2 GbS marked untested/not supported until then, and link
  issue #43 from the README compatibility section so #9 is not mistaken for
  completed model validation.
- Hardware validation is separate from the connection diagnostics work in
  issues #16/#34 and from fork-only TLS/pinning differences; do not mix those
  reports into this checklist.
