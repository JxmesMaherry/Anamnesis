# Anamnesis v0.2.2 for Apple Silicon

This release focuses on installation. The distribution process checks Developer ID signatures on Anamnesis, its Restic backup helper and the disk image. Publication requires Apple acceptance and verified notarisation tickets for the app and disk image.

## Install on your Mac

1. Download `Anamnesis_0.2.2_aarch64.dmg` and its matching `SHA256SUMS.txt` from the release assets.
2. Open the DMG, drag **Anamnesis** to **Applications**, then eject the image.
3. Open Anamnesis from **Applications**. macOS may ask you to confirm the first launch or grant access to a drive. If the developer cannot be verified, stop and check the download.
4. Follow the [Mac mini setup guide](https://github.com/JxmesMaherry/Anamnesis/blob/main/docs/MAC-MINI-SETUP.md) for your archive SSD, encrypted backups, local model and optional Tailscale access.

## Upgrading

Quit the existing app before replacing it in Applications. Keep your existing archive, backup repository and recovery key. Check the most recent backup and private access in **Archive setup**. The archive format and application identifier are unchanged.

The app targets Apple Silicon and macOS 13 or later. Ollama and Tailscale have their own system requirements.
