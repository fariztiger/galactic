# Publishing `bobquantum` to npm

Exact commands, in order, for the first publish and for every release after it. Everything below was run against the packed tarball before it was written down; the only step this repository cannot perform is the login.

> **Never publish from a shared sandbox or CI box you do not control.** The publish token is equivalent to write access to the package name.

---

## 0. Preconditions

- Node **22+**, npm **10+** (`node -v && npm -v`)
- An npm account with **2FA enabled** — required to publish a public package
- Push access to `The-Sovereign-Protocol/projeksesat` (the `repository` field points there)

## 1. Confirm the name is still free

The name is unclaimed but unregistered. Nothing reserves it until you publish.

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://registry.npmjs.org/bobquantum
# 404 → available   200 → taken, stop and pick another name
```

## 2. Sanity gate, locally

```bash
cd bobquantum
npm ci
npm test              # 141 tests; also runs as prepublishOnly, so a red suite blocks publishing
npm run pack:check    # 100 files, ~89 kB, no tests, dist present
npm run publish:dry   # must print: "with tag alpha and public access (dry-run)"
```

If step 4 prints **tag latest**, stop — a prerelease on `latest` means `npm i bobquantum` installs it for everyone who did not ask. Use the scripts, which pass `--tag` explicitly.

## 3. Decide the version

`0.2.0-alpha.1` is the right first publish **while FN-DSA is not final and the recovery rule set is a proposal, not the network's spec**. Semver for this package:

| Change | Version |
|---|---|
| New rule, new scheme, wire-visible change | minor (`0.3.0-alpha.1`) |
| Fix that keeps bytes and signatures identical | patch (`0.2.0-alpha.2`) |
| Anything that changes `DEFAULT_DOMAIN`, scheme codes or account layout | major, and say so loudly |

Bump it, then update `CHANGELOG.md` in the same commit:

```bash
npm version 0.2.0-alpha.2 --no-git-tag-version
```

## 4. Log in (interactive, your machine)

```bash
npm login --auth-type=web
npm whoami            # must print your username
```

If you are on a box without a browser, create a **granular access token** on npmjs.com with:

- **Packages and scopes:** read and write, scoped to `bobquantum`
- **We recommend:** enable "Bypass 2FA" for this token, otherwise `npm publish` needs an OTP every time
- **Expiry:** short — 7 days for a one-off publish

Then:

```bash
npm config set //registry.npmjs.org/:_authToken=<TOKEN>   # or export NODE_AUTH_TOKEN=<TOKEN>
```

Do not commit a token, do not paste one into this repository, and `npm logout` afterwards if the machine is shared.

## 5. First publish

```bash
cd bobquantum
npm run publish:alpha        # = npm publish --tag alpha --access public
```

`prepublishOnly` runs the test suite first; a failure aborts the publish before anything reaches the registry.

## 6. Verify what actually landed

```bash
# 1. tags: expect alpha, and no latest
npm view bobquantum dist-tags

# 2. version metadata
npm view bobquantum version repository.url license

# 3. install it the way a stranger would
cd $(mktemp -d) && npm init -y >/dev/null
npm i bobquantum@alpha
node --input-type=module -e "import {createProvider,SCHEME_IDS} from 'bobquantum'; console.log(SCHEME_IDS.length, createProvider('falcon-512').keygen().publicKey.length)"
npx --no-install bobquantum size falcon-512 | head -5

# 4. signatures (provenance attestation, if published with --provenance)
npm audit signatures
```

Expected: `7 schemes`, a `897`-byte Falcon public key, a footprint table, and `alpha: 0.2.0-alpha.1` with **no `latest`**.

## 7. Tag the release in git

```bash
cd ..                      # repository root of The-Sovereign-Protocol/projeksesat
git tag -a bobquantum-v0.2.0-alpha.1 -m "bobquantum 0.2.0-alpha.1"
git push origin bobquantum-v0.2.0-alpha.1
```

The workflow file must sit at the hosting repository's root — `.github/workflows/bobquantum-publish.yml` — because GitHub only runs workflows from there. It already targets `working-directory: bobquantum`.

The tag is what the CI workflow (`.github/workflows/bobquantum-publish.yml`) listens for, and what the provenance attestation points at.

## 8. Release notes in the README

Change the install block from “clone the repo” to:

```bash
npm i bobquantum@alpha    # prerelease line; 1.0 will move to latest
```

Leave the clone instructions below it for contributors.

---

## Subsequent releases

```bash
cd bobquantum
# 1. make the change + tests
npm test
# 2. bump and document
npm version 0.2.0-alpha.3 --no-git-tag-version
$EDITOR CHANGELOG.md
# 3. commit, tag, push
git commit -am "bobquantum 0.2.0-alpha.3"
git tag -a bobquantum-v0.2.0-alpha.3 -m "bobquantum 0.2.0-alpha.3"
git push origin main --follow-tags
# 4. publish (or let CI do it from the tag)
npm run publish:alpha
```

Mistakes, in descending order of severity:

```bash
npm deprecate bobquantum@0.2.0-alpha.2 "Use 0.2.0-alpha.3: recovery nonce check was wrong"
npm unpublish bobquantum@0.2.0-alpha.2 --force   # only within 72h, and it breaks installs
```

Prefer **deprecate**; unpublish is a last resort.

## CI path, with provenance

`.github/workflows/bobquantum-publish.yml` publishes from GitHub Actions and attaches a provenance attestation linking the tarball to this commit — the strongest signal available for a crypto library, and it means the publish token never touches a laptop.

One-time setup:

1. On npmjs.com → **Access Tokens** → *Granular* → package `bobquantum`, **Read and write**, **Bypass 2FA**, 30-day expiry.
2. In GitHub → **Settings → Secrets and variables → Actions** → new secret `NPM_TOKEN`.
3. GitHub → **Actions → Publish bobquantum → Run workflow** → choose `alpha`.

After the first publish you can drop the token entirely with **Trusted Publishing**: npmjs.com → package → *Settings → Trusted publisher* → GitHub Actions, repository `The-Sovereign-Protocol/projeksesat`, workflow `bobquantum-publish.yml`. Then delete `NPM_TOKEN` and the workflow publishes on OIDC alone (it upgrades the npm CLI for this — Node 22 ships npm 10, which predates trusted publishing).

The workflow refuses to:

- publish a version that does not match a `bobquantum-v*` tag,
- put a prerelease on `latest`,
- publish if the test suite fails.

---

## What must never happen

- A prerelease on `latest`.
- `--access restricted` on a public package (it is public by `publishConfig`).
- Publishing a tarball whose `dist/` predates `src/` — `prepublishOnly` rebuilds, so do not use `--ignore-scripts`.
- A token in a commit, a screenshot, or a chat message.
