# macOS releases

The current public [v0.2.1 preview](https://github.com/JxmesMaherry/Anamnesis/releases/tag/v0.2.1) is ad-hoc signed. Version 0.2.2 is a release candidate pending Developer ID signing and Apple notarisation. See [Apple signing setup](APPLE-SIGNING.md).

## Build modes

| Purpose | Command or workflow | Output |
| --- | --- | --- |
| Local development | `npm run dmg` | Ad-hoc DMG in `apps/desktop/src-tauri/target/aarch64-apple-darwin/release/bundle/dmg/` |
| Local distribution | `npm run dmg:signed` | Verified DMG and SHA-256 file in `.artifacts/signed/<version>/` |
| GitHub build test | Run **macOS DMG** on main with signing unchecked | `Anamnesis-development-only` artifact for seven days |
| GitHub signing rehearsal | Run **macOS DMG** on main with signing checked | Apple submission, verified installer artifact, no public release |
| GitHub publication | Push a matching version tag after setting up signing | A GitHub release after all checks pass |

[GitHub Actions](https://github.com/JxmesMaherry/Anamnesis/actions/workflows/release.yml) runs the full CI suite before packaging. The build job tests the bundled app and Restic without Apple credentials. For signed builds, an isolated macOS job restores the app from this run, signs and notarises it and the DMG, removes signing credentials, then verifies the mounted app again. The published DMG must match the digest from that verification job. A missing signing identity, rejected submission, missing ticket, failed assessment or mismatched checksum stops publication.

## Publish from GitHub

1. Configure and protect the [macos-signing environment](APPLE-SIGNING.md#optional-github-signing). Run a signed rehearsal from main. Check the resulting DMG on a fresh Mac account.
2. Update the root, desktop, MCP, Tauri and Cargo versions, lockfiles and release notes together. Check the reviewed main commit and confirm the release tag is unused.
3. Once ready to publish, run the commands below from the reviewed checkout. A tag push submits the software to Apple and publishes automatically after successful verification.

```sh
version=$(node -p "require('./package.json').version")
node scripts/check-version.mjs "v$version"
git tag -a "v$version" -m "Anamnesis $version"
git push origin "refs/tags/v$version"
```

4. Wait for the publish job to finish. Download both assets from the [release page](https://github.com/JxmesMaherry/Anamnesis/releases). From the download folder, run `shasum -a 256 -c SHA256SUMS.txt`. From the matching source checkout run `npm run signing:verify -- /absolute/path/to/installer.dmg`. Update the README's public download links after publication.

The publish job can resume a draft. It refuses to replace an existing public release. All 0.x releases are previews. Each build gets its own checksum after stapling. Leave past tags and installer checksums intact.

For a local development build, install [the prerequisites](DEVELOPMENT.md), run `npm ci`, then `npm run dmg`. Test the result with `scripts/verify-bundle.sh /path/to/Anamnesis.app /path/to/file.dmg`. This smoke test checks bundle identity, ARM64 binaries, executable behaviour, embedded resources, signature integrity and the DMG structure. Developer ID and Apple tickets are checked separately by `npm run signing:verify`.
