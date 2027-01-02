# Testing the plugin against the QEMU grinder

The repository's Node tests use a synthetic WebSocket peer. This guide adds a
real integration pass against the from-SWU QEMU grinder, using the plugin's
actual `plugin.js` and a plain-WS bridge in front of the VM's TLS WSS.

Prerequisites: Node 22+ (for `test/vm-integration.mjs`), Python 3 (for
`tools/ws-bridge.py` and the VM helper), `openssl` if minting tokens needs it,
and a checkout of the research repository with its `tools/virtual-grinder` and
QEMU/SWU assets. The commands below assume that checkout is at
`/path/to/mahlkoenig-e64ws-local-research`.

> The bridge disables TLS verification **only for the disposable VM**. The
> plugin itself keeps its normal `ws`/`wss` behavior and deliberately has no
> self-signed bypass.

## 1. Start the VM

```sh
cd /path/to/mahlkoenig-e64ws-local-research
tools/virtual-grinder/from_swu.sh /tmp/vg-swu
VG_ROOT=/tmp/vg-swu/vm E64_FW_DIR=/tmp/vg-swu/fw \
  tools/virtual-grinder/vg up
VG_ROOT=/tmp/vg-swu/vm E64_FW_DIR=/tmp/vg-swu/fw \
  tools/virtual-grinder/vg status
```

Expected: `HTTPS 200`, `WSS RequestDriverStateResult`, and the HMI at
`https://127.0.0.1:28443/login.php`.

![QEMU grinder home screen](assets/home-screen.png)

## 2. Mint a local WSS token

The vendor server trusts the `/tmp/tok_<64hex>` file used by the PHP login.
This is a disposable local token:

```sh
VG=/path/to/mahlkoenig-e64ws-local-research/tools/virtual-grinder/vg
export VG_ROOT=/tmp/vg-swu/vm E64_FW_DIR=/tmp/vg-swu/fw
TOKEN=$(python3 -c 'import secrets; print(secrets.token_hex(32))')
EXP=$(( $(date +%s) + 1800 ))
PAYLOAD="{\"sessionId\":\"plugin-vm\",\"token\":\"$TOKEN\",\"role\":\"Owner\",\"expires\":$EXP}"
B64=$(printf '%s' "$PAYLOAD" | base64)
"$VG" shell "echo $B64 | base64 -d > /tmp/tok_$TOKEN"
printf '%s\n' "$TOKEN" > /tmp/e64-vm-token
```

## 3. Run the plain-WS bridge

The VM WSS is TLS-only and uses the shipped self-signed certificate. This
test-only bridge accepts `ws://127.0.0.1:19997` and forwards it to
`wss://127.0.0.1:29997`:

```sh
python3 tools/ws-bridge.py 19997 29997
```

The two positional arguments are the local listen port (default `19997`) and
the VM WSS target port (default `29997`). In Decaid, configure one instance:

```json
[{"id":"vm","name":"QEMU E64","scheme":"ws","host":"127.0.0.1","port":19997,"pollMs":0}]
```

and the matching token:

```json
{"vm":{"host":"127.0.0.1","token":"<the token from step 2>"}}
```

![Machine-to-machine screen](assets/machine-to-machine.png)

## 4. Run the real plugin integration

```sh
E64_VM_TOKEN=$(cat /tmp/e64-vm-token) node test/vm-integration.mjs
```

`E64_VM_TOKEN` is required; `E64_VM_PORT` overrides the bridge port (default
`19997`).

Observed on 2026-10-31:

```text
published {"state":"idle","observedSetting":"0"}
machineInfo 200 {"grinderType":"E64 WS", ...}
config 200 {"adcOversampling":64,"adcTimeoutMs":1000,...}
ok disconnected=false
```

The `observedSetting` value is present only after a valid
`ddSensorFailed:false` state reply. To exercise it, calibrate the DD sensor in
the virtual grinder first, using the VM's own tooling (outside this repository).

The state must then report `agsaStatus:"Normal"`, `ddSensorFailed:false` and a
safe integer `ddValueDum`.

## What this proves

- The real plugin parser, state normalizer and diagnostics paths work on a
  vendor `RequestDriverStateResult`, not just the mock.
- The setting observation is gated on the sensor-valid flag and is cleared when
  the value expires or the session is replaced.
- With `AllowControl` off (the default), the plugin registers only the
  read-only driver: no `start`, `setRpm`, motor or grind-setting handlers.
  Control is covered by the simulator tests in `test/sim-e2e.test.mjs` and
  `ci/host_sim_test.dart` (see `docs/DEBUG_MODE.md`).

It does **not** prove physical-hardware compatibility, self-signed `wss`
support (the plugin intentionally rejects it), or a full Decaid GUI install.
The upstream Decaid host-compatibility tests
(`ci/host_manifest_compat_test.dart`, `ci/host_runtime_test.dart`) run in CI
against upstream `main`; `min-host-version` runs the manifest compatibility test
against the pinned `v0.9.6-beta.2` host (`36b1f74d9`), the first tagged host
that enforces `minDecaidVersion`. The Linux app smoke pins the same release, and
`ci/host_sim_test.dart` runs against the fork pin `a0dede24`. Those exercise
the real JS host boundary, not the GUI.
