---
status: proposed
date: 2026-12-08
decision-makers: proposal only, written by the working agent; the owner decides
---

# Capture a window with its on-screen text: use the system's text recognition, and add no OCR dependency for now

## Context and Problem Statement

The TODO asks for **Capture a window with its on-screen text**: a snapshot of a desktop window plus the text the system
can already read from it, attached to the draft, so the agent can see a UI the person cannot paste.

The snapshot itself needs no new dependency: Electron's `desktopCapturer.getSources({ types: ['window'] })` lists the
windows and returns a thumbnail of each, and `thumbnail.toPNG()` gives the image that can be attached to a draft like a
pasted image. On macOS the first capture asks for the Screen Recording permission; on Windows and Linux it does not.

The text is the open question. Electron has no API for the text shown in another application's window. There are three
ways to get it:

- the operating system's own text recognition, called through a small program of that system;
- an OCR library bundled with the app;
- the accessibility tree of the other application, which holds the text of its controls.

## Considered Options

- **System text recognition, no new dependency.**
  - macOS 10.15+: the Vision framework (`VNRecognizeTextRequest`), called from a short Swift or Objective-C helper that
    ships with the app, or through the `shortcuts` command where a shortcut exists. Languages depend on the macOS
    version (macOS 13 added more languages, among them Polish on recent versions).
  - Windows 10+: `Windows.Media.Ocr` (WinRT), called from a small helper or a PowerShell script; the languages are the
    installed OCR language packs.
  - Linux: no system OCR. Offer the snapshot only, or the person's installed `tesseract` if it is on the PATH.
- **Bundled OCR library: `tesseract.js`** (Apache-2.0). Runs in WebAssembly, works on every system, but adds a
  dependency, the WebAssembly core and a language data file per language (several MB each), and is slower and less
  accurate than the system engines on small UI text.
- **Accessibility tree of the other application.** macOS Accessibility API, Windows UI Automation, Linux AT-SPI. It
  gives the real text of controls, not a guess from pixels, but needs native code or system scripting on each system,
  a permission on macOS, and many apps (games, canvases, Electron apps without accessibility turned on) expose little.
- **No text.** Attach only the snapshot and let a vision-capable agent read it. Nothing new is needed, but the TODO's
  "text" part is missing.

## Decision Outcome

Proposed option: **System text recognition, no new dependency**, with the snapshot from `desktopCapturer`.

- The feature is split in two steps. Step 1 attaches the window snapshot only (no new dependency, can start now). Step 2
  adds the text from the system's engine on macOS and Windows; on Linux it uses `tesseract` only when the person has it.
- No OCR library is added unless the owner decides the system engines are not enough. If one is needed, `tesseract.js`
  is the candidate, with only the needed language data shipped.
- The text and the image stay on this computer; they go to an agent only as part of the draft the person sends.
- The privacy sheet gets an entry for the screen capture when step 1 is built.

This record is a proposal: nothing is implemented by it.

### Consequences

- Good, because the app stays without a new dependency and without large language data files.
- Good, because the system engines are tuned for screen text and use the languages the person installed.
- Bad, because three systems need three small helpers, and Linux gets text only with `tesseract` installed.
- Bad, because macOS asks for the Screen Recording permission on the first capture, and the person may refuse it.

### Confirmation

When step 1 is built: a test of the source list and thumbnail handling with a fake `desktopCapturer`, and a check on
each system by the owner. When step 2 is built: tests of the helper output parsing with recorded output.

## More Information

- TODO: `.docs/TODO.md`, "Capture a window with its on-screen text".
- Electron `desktopCapturer`: https://www.electronjs.org/docs/latest/api/desktop-capturer
