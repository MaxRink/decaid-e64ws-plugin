# Dependency audit

What this repository pins, what the registry says is current, and what is
deliberately held. A closed Dependabot pull request is not an applied upgrade,
so this file records the fact and the reason: a PR that was closed because the
work landed elsewhere should not be reopened.

The pins and action SHAs below were refreshed from the checked-in manifests and
workflows on 2027-01-01 after later Dependabot merges; the registry "latest"
values were read on 2026-11-26. Re-query the registries before upgrading.

## How to re-check

```sh
# npm
npm view @playwright/test version
# An action's newest release, and the commit a tag points at
curl -s https://api.github.com/repos/actions/checkout/releases/latest | grep tag_name
curl -s https://api.github.com/repos/actions/checkout/git/ref/tags/v7.0.1 | grep '"sha"'
```

The SHAs below are quoted in full precisely so those commands can be run against
them; a truncated SHA cannot be compared to a `git/ref/tags` reply.

## Current pins

This repository has one npm dependency and one Python test requirement, and no
containers and no Gradle build, so Dependabot's `npm`, `pip` and
`github-actions` entries are the complete surface.

| Dependency | Pinned now | Last checked stable (2026-11-26) |
| --- | --- | --- |
| `@playwright/test` (dev) | 1.66.1 | 1.65.1 at the audit; 1.66.1 after later updates |
| `PyYAML` (test) | ≥6.0.5,<7 | 6.0.4 at the audit |

`package-lock.json` (lockfileVersion 3) resolves the single dev dependency tree —
`@playwright/test` 1.66.1 → `playwright` 1.66.1 → `playwright-core` 1.66.1.

### The Python requirement

`requirements-dev.txt` arrived with the 0.8.0 release preparation. It declares
PyYAML alone, and it is test-only: a release is cut from the names in
`scripts/package-plugin.py`'s `FILES` tuple, which does not include this file.
It is still tracked by Dependabot because it is load-bearing — the release gate
fails without it, rather than skipping:

- `test/release_assets_test.py::PublishStepRuntimeTests` loads the publish step
  out of `.github/workflows/release.yml` with `yaml.safe_load` and runs it under
  `bash` against a stub `gh`, which is the only proof that a release attaches one
  archive per channel;
- `ci.yml` runs `python3 -m pip install -r requirements-dev.txt` before that
  suite, and `release_assets_test.py` asserts both that CI installs it and that
  the file names PyYAML, so removing either half fails the suite;
- the file's current constraint is `>=6.0.5,<7`. The audit snapshot was
  `>=6.0.2,<7` at `6.0.4`; #32 raised it to `>=6.0.4,<7`, and #42 raised the
  floor to `6.0.5`. The `<7` ceiling is what keeps a future major off this
  branch, which is why there is no `ignore` entry for it in
  `.github/dependabot.yml`.

## Dependabot PRs

| Dependabot PR | Dependency | From | To | Outcome |
| --- | --- | --- | --- | --- |
| #8 | the github-actions group (4 updates) | various | see the actions table below | **merged**, merge commit `564fc31a2a48a5e16daed58ee078852b5af52c28` |
| #13 | `@playwright/test` | 1.64.0 | 1.65.1 | **merged**, merge commit `69c96786950903ec508441538370ed5afbe05592` |
| #32 | `PyYAML` requirement | `>=6.0.2,<7` | `>=6.0.4,<7` | **merged**, commit `32dc22745fa5a7f39c25f8b51693cc15d123d86e` |
| #39 | `@playwright/test` | 1.65.1 | 1.66.1 | **merged**, commit `fd1085336c064d52ce46d3c6a4f10fb793b71ac5` |
| #41 | github-actions group (3 updates) | see actions table | setup-node 7.2.0, cache 6.1.0, flutter-action 2.24.0 | **merged**, commit `4e25269a3fcc8bbb687566013c3fc6fbce4f9dc5` |
| #42 | `PyYAML` requirement | `>=6.0.4,<7` | `>=6.0.5,<7` | **merged**, commit `8d10d474901a66b49fa66686affe975d0b3fb8bb` |

All six were merged; none was closed unmerged. #13/#8 describe the state at the
original audit, while #32, #39, #41 and #42 landed afterwards. #42 superseded
#32's PyYAML floor, and #39/#41 moved the lockfile and actions to the pins in
the tables above.

## GitHub Actions

Every action is pinned to a full 40-character commit SHA, not a moving tag. Each
SHA below was confirmed to be the commit its newest release tag points at.

| Action | Pinned SHA (full) | Release |
| --- | --- | --- |
| `actions/checkout` | `3d3c42e5aac5ba805825da76410c181273ba90b1` | v7.0.1 |
| `actions/setup-node` | `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` | v7.2.0 |
| `actions/cache` | `55cc8345863c7cc4c66a329aec7e433d2d1c52a9` | v6.1.0 |
| `actions/upload-artifact` | `cf430e030ddbb5b0abf93d22962f4752f3646cd9` | v7.0.2 |
| `actions/download-artifact` | `9000827ccba6bdab643e8b6fd33ac0654aef8333` | v8.0.2 |
| `subosito/flutter-action` | `65e5822761c45b7f5db6a348c78e39e77e3ff2dc` | v2 |

## Deliberately held

Nothing. There is no `ignore` in `.github/dependabot.yml` and there should be
none: adding one without a reason would be worse than the churn it prevents. If a
future closure is a decision rather than an accident, it belongs here next to the
registry version that was not adopted.

## Test counts

Measured on **main `4e25269`** (2027-01-01). The test suite and counts moved as
files were added: 94 on `f3369de`, 103 on `854be31`, 119 on `6a0051e`, 123 on
`4e25269`. No existing test count changed in the last update;
`test/plugin.test.mjs` holds 94.

| Command | Result |
| --- | --- |
| `npm test` | **123 pass**, 0 fail, 0 skipped |
| `npm run check:docs` | 66 relative links resolve across 13 documents |
| `npm run package` | deterministic archive under `dist/` |
| `E64_SIM_ROOT=<research checkout> node --test test/sim-e2e.test.mjs` | 20 pass, 0 fail (private simulator required) |
| `npm run test:http` | 2 passed |
| `npm run test:ui` | 14 tests (needs Chromium via `npx playwright install chromium`; run in CI) |

`npm test` runs:

```
node --test test/plugin.test.mjs test/mock-server.test.mjs \
  test/identity.test.mjs test/docs.test.mjs test/host-capabilities.test.mjs
```

| File | Tests |
| --- | --- |
| `test/plugin.test.mjs` | 94 |
| `test/mock-server.test.mjs` | 2 |
| `test/identity.test.mjs` | 9 |
| `test/docs.test.mjs` | 7 |
| `test/host-capabilities.test.mjs` | 11 |
| **total** | **123** |

`test:sim` imports the E64 simulator from the sibling research repository, so it
needs `E64_SIM_ROOT` pointing at a checkout of `mahlkoenig-e64ws-local-research`,
or `E64_SIM_OPTIONAL=1` to skip. Without either it fails with
`E64 simulator not found` — an environment signal, not a regression, and the
reason it is worth writing down here.
