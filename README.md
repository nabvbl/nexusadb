# NexusADB

![NexusADB — Obsidian Crimson](docs/assets/hero.png)

**Android device management from a dedicated Windows desktop workbench.**

[![Release](https://img.shields.io/github/v/release/nabvbl/nexusadb?color=cc3547)](https://github.com/nabvbl/nexusadb/releases) [![CI](https://github.com/nabvbl/nexusadb/actions/workflows/ci.yml/badge.svg)](https://github.com/nabvbl/nexusadb/actions/workflows/ci.yml) [![MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

## Download for Windows

| Installer (x64) | Portable (x64) |
| --- | --- |
| [Download setup](https://github.com/nabvbl/nexusadb/releases/download/v1.0.0/NexusADB-1.0.0-windows-x64-setup.exe) | [Download portable](https://github.com/nabvbl/nexusadb/releases/download/v1.0.0/NexusADB-1.0.0-windows-x64-portable.exe) |

[Release notes](https://github.com/nabvbl/nexusadb/releases/tag/v1.0.0) · [SHA-256 checksums](https://github.com/nabvbl/nexusadb/releases/download/v1.0.0/SHA256SUMS.txt)

Unsigned binaries may trigger Windows SmartScreen. Verify the source and checksum; keep Windows security protections enabled.

## Workspaces

![Connected device dashboard](docs/assets/screenshots/dashboard.png)

| Packages | Debloat & Cleanup |
| --- | --- |
| ![Packages](docs/assets/screenshots/packages.png) | ![Debloat](docs/assets/screenshots/debloat.png) |
| **File Manager** | **Device Intelligence** |
| ![Files](docs/assets/screenshots/files.png) | ![Intelligence](docs/assets/screenshots/intelligence.png) |

<details><summary>More application screenshots</summary>

| Workspace | Screenshot |
| --- | --- |
| Devices | ![Devices](docs/assets/screenshots/devices.png) |
| Screen Mirror | ![Mirror](docs/assets/screenshots/mirror.png) |
| Operations | ![Operations](docs/assets/screenshots/operations.png) |
| Snapshots | ![Snapshots](docs/assets/screenshots/snapshots.png) |
| Diagnostics | ![Shell](docs/assets/screenshots/console.png) |
| Logcat | ![Logcat](docs/assets/screenshots/logcat.png) |
| Automation | ![Automation](docs/assets/screenshots/macros.png) |
| Audit | ![Audit](docs/assets/screenshots/audit.png) |
| Settings | ![Settings](docs/assets/screenshots/settings.png) |

</details>

Actual packaged application captures connected to a physical Android device, with private fields redacted. Handset artwork is illustrative. Empty states reflect actual captured conditions.

## Features

- Connected-device dashboard with observed battery, memory, hardware and transport status.
- Package management for Android user 0, APK inspection and export, UAD-ng recommendations.
- Package-state snapshots and operation history.
- Shared-storage file management and SHA-256 checked uploads/downloads.
- Optional scrcpy mirroring presets, device controls, shell, logcat and reusable macros.
- Read-only security inspection, device comparison and wireless-debugging pairing.

## Installation and connection

Windows x64 is the released platform. Install [Android SDK Platform-Tools](https://developer.android.com/tools/releases/platform-tools) separately. For mirroring, install [scrcpy](https://github.com/Genymobile/scrcpy). Select trusted executable paths in Settings or add them to PATH.

**USB:** enable Developer options and USB debugging, connect using a data-capable USB cable, and accept the authorization prompt. Select the device in NexusADB.

**Wireless:** Android 11+ supports pairing from Intelligence using the Wireless debugging pairing endpoint and code. Connect using the separate debugging endpoint. Older Android devices require an authorized USB ADB session first (`adb tcpip 5555`); then use Connect on a trusted network. Disable wireless debugging when finished.

## Safety and limitations

Review risk and dependencies before changing packages. UAD-ng data is advisory. Snapshots record package state, not application data, and require matching device identity for restore. Reboots and shell commands can disrupt the device. Back up important data first.

Windows x64 was built and launched locally. A physical Redmi 7 on Android 10 was used for read-only TCP/IP testing. Other OEMs, physical mutations, clean-VM installation/uninstallation, multi-device, sustained stream and full scaling coverage remain unverified. Storage metrics may be unavailable. Package management is scoped to user 0; split APK installation is unavailable. ADB and scrcpy are external. No code signing or automatic update service.

## Troubleshooting

- **No device:** run `adb devices`, unlock the device and approve debugging. Check Settings for executable discovery.
- **Offline:** check the cable or network and local ADB server.
- **Catalog unavailable:** use Update catalog in Packages. Internet access to upstream UAD-ng is required.
- **Mirror unavailable:** install scrcpy separately and configure its path.
- **Transfer verification failure:** compatible device-side checksum support is required.

## Architecture and build

Electron main process manages the ADB client, device registry, scoped sessions, IPC validation and SQLite persistence. A context-isolated preload connects to the React/TypeScript renderer. The interface uses Tailwind CSS, Radix UI, TanStack and Zustand. scrcpy runs externally.

With Node.js 22 and npm on Windows:

```sh
npm ci
npm run typecheck
npm test
npm run build
npm run dev
npm run package:win
```

See [contributing](CONTRIBUTING.md), [security reporting](SECURITY.md) and [changelog](CHANGELOG.md).

## License and credits

Original NexusADB code is [MIT](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) covering Electron/Chromium, adbkit, UAD-ng, scrcpy, fonts and icons.
