---
name: release-framework
description: >-
  Release an SMA1 Framework version: SemVer bump FRAMEWORK_VERSION, update
  CHANGELOG.md, regenerate framework-manifest.json, verify, and create git tag
  vX.Y.Z. Use when cutting a framework release, bumping FRAMEWORK_VERSION, or
  publishing changelog notes.
---

# Release framework

For **framework maintainers** shipping a new `FRAMEWORK_VERSION`. Forks bumping their own app use `APP_VERSION` only — not this skill.

The mechanical steps are scripted (`npm run release:framework`, framework repo only — `scripts/` is not synced to forks). This skill covers the judgement around it: choosing the version, changelog wording, and catalogue lifecycle.

## SemVer (`FRAMEWORK_VERSION`)

| Bump | When |
| ---- | ---- |
| **MAJOR** | Breaking changes for forks (renamed APIs, removed features, markup / selectors forks depend on, mandatory path moves without aliases) |
| **MINOR** | New backwards-compatible components, APIs, or distribution surface |
| **PATCH** | Bug fixes, docs, non-breaking polish |

`npm run release:framework -- --suggest` proposes a bump from `[Unreleased]` (`**Breaking` → major, an `### Added` section → minor, else patch). It is a hint — confirm with the user before choosing.

## 1. Prepare `[Unreleased]`

Before running the script, make sure root `CHANGELOG.md` ([Keep a Changelog](https://keepachangelog.com/) style) is ready:

1. Every shipped change has an entry under `[Unreleased]`, grouped as Added / Changed / Deprecated / Removed / Fixed / Security (in that order).
2. Breaking changes are marked `**Breaking (area):**` with fork migration notes.
3. The `[Unreleased]: …/compare/vX.Y.Z...HEAD` footer link points at the current version (the script checks this).

## 2. Catalogue, agent files, and lifecycle

1. Ensure [../_shared/component-map.md](../_shared/component-map.md) and [`scripts/lib/framework-catalogue.mjs`](../../../scripts/lib/framework-catalogue.mjs) match the tree (components **and** `AGENT_SKILLS` / `AGENT_RULES`).
2. **Moves (same id):** keep the id; set new `files`; list old paths in `previousFiles`. Never put a `previousFiles` / retired path back into a live `files` entry — `npm run manifest:framework` rejects path reuse.
3. **Deprecate → retire (two releases minimum):**
   - First release: add the id to `DEPRECATED` (still in `COMPONENTS` / `AGENT_SKILLS`) with `deprecatedIn`, optional `replacedBy` / `previousFiles`.
   - Later release: remove from the live map; add to `RETIRED` with `deprecatedIn`, `retiredIn`, and `previousFiles`. Manifest generation refuses retire without `deprecatedIn`.
4. Commit these changes first — the script requires a clean working tree.

## 3. Run the release script

```bash
npm run release:framework -- <X.Y.Z | major | minor | patch> --dry-run   # preview
npm run release:framework -- <X.Y.Z | major | minor | patch>             # apply
# optional: --date YYYY-MM-DD (defaults to today)
```

It refuses a dirty tree, a non-SemVer or non-increasing version, an empty `[Unreleased]`, an existing tag, or a stale `[Unreleased]` link. Then it:

1. Sets `FRAMEWORK_VERSION` in `app/version.js` (keeps `APP_VERSION` at `0.0.0`) and `frameworkVersion` in `framework.lock.json`.
2. Moves `[Unreleased]` into `## [X.Y.Z] - YYYY-MM-DD`, leaves an empty `[Unreleased]`, and updates the footer compare links.
3. Runs `manifest:framework`, `verify:framework`, `lint`, and `test` (stops on the first failure).
4. Prints the commit, tag, and push commands. It never commits, tags, or pushes.

To undo before committing: `git checkout -- CHANGELOG.md app/version.js framework.lock.json framework-manifest.json`.

## Checklist

- [ ] `[Unreleased]` complete; breaking changes marked with migration notes
- [ ] `.cursor/skills/_shared/component-map.md` matches the current component tree
- [ ] `scripts/lib/framework-catalogue.mjs` matches the component map + agent catalogues
- [ ] Deprecate/retire / `previousFiles` updates follow the two-stage rules; no retired path reuse
- [ ] USAGE / AGENTS / demo updated for any shipped API (see `.claude/rules/usage-docs.md`)
- [ ] Optional: regenerate README scroll media with `npm run capture:demo` when the demo changed materially (see [DEVELOPMENT.md](../../../DEVELOPMENT.md))
- [ ] `npm run release:framework -- <version>` succeeded
- [ ] **Git tag `vX.Y.Z` created** on the release commit (mandatory — sync fetches by tag)

## Tagging (mandatory)

After the release commit exists locally:

```bash
git tag -a "vX.Y.Z" -m "SMA1 Framework vX.Y.Z"
```

- Do **not** push the tag unless the user asks.
- Pushing the tag runs [`.github/workflows/release.yml`](../../../.github/workflows/release.yml): it checks the tag against `FRAMEWORK_VERSION`, the lock, and the CHANGELOG (`release:framework -- --check`), runs lint / test / verify, and creates the GitHub Release (title `SMA1 vX.Y.Z`; notes = the CHANGELOG section followed by GitHub’s generated PR list). An existing release for the tag is left unchanged. If the check fails, the tag points at the wrong commit — fix and re-tag before forks sync.
- Do **not** skip the tag: untagged `FRAMEWORK_VERSION` values break `npm run sync:framework` fetch mode for forks.
- If a version was published without a tag historically, create the annotated tag on the version-bump commit as soon as practical (example: `v0.9.0` → commit that set `FRAMEWORK_VERSION` to `0.9.0`).

## Upgrade the forks

Only when the user asks, and after the tag is on GitHub:

```bash
npm run upgrade:forks -- --dry-run   # preview: pushes nothing
npm run upgrade:forks                # opens a PR in each outdated fork
```

Suggest `--agent needed` when the release is simple for apps. Report the PR links, drafts, and failures; do not merge. Options: **Upgrading the forks** in [DEVELOPMENT.md](../../../DEVELOPMENT.md#upgrading-the-forks).

## Finish

Run **`health-check`**. Summarize the release notes for the commit/PR body. Remind the user that forks need the pushed tag before `--version` sync works against GitHub, and that `npm run upgrade:forks` can then open the upgrade PRs.
