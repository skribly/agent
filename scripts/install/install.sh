#!/usr/bin/env bash
# One-line installer of Skribly Agent for macOS and Linux, served as https://agent.skribly.pl/install.sh:
#   curl -fsSL https://agent.skribly.pl/install.sh | bash
# It picks the file of this system from the GitHub Releases of skribly/agent (the fixed names of
# scripts/release.mjs), checks its SHA-256 against the release's SHA256SUMS.txt and stops on any difference.
# macOS: copies "Skribly Agent.app" from the disk image into /Applications, or ~/Applications when /Applications is not
# writable, and removes the quarantine flag, so the first start shows no Gatekeeper dialog. curl sets no quarantine flag
# itself; the removal is a second guard. The app stays unsigned (ad-hoc signature only).
# Linux: installs the .deb or .rpm with the package manager when it runs as root or sudo can ask for a password,
# otherwise the AppImage into ~/.local/bin with a menu entry, with no sudo.
# Settings, all optional: SKRIBLY_VERSION=1.1.0 (a given release instead of the latest), SKRIBLY_APP_DIR (macOS
# target folder), SKRIBLY_LINUX_FORMAT=deb|rpm|appimage, SKRIBLY_BIN_DIR (AppImage folder, default ~/.local/bin).
# The whole script is one function called on its last line, so a cut download runs nothing.
set -euo pipefail

skribly_install() {
  local repo="https://github.com/skribly/agent"
  local base="$repo/releases/latest/download"
  if [ -n "${SKRIBLY_VERSION:-}" ]; then
    base="$repo/releases/download/v${SKRIBLY_VERSION#v}"
  fi

  say() { printf '\033[1m==>\033[0m %s\n' "$*"; }
  fail() {
    printf 'Error: %s\n' "$*" >&2
    exit 1
  }
  fetch() {
    curl --proto '=https' --tlsv1.2 -fL --retry 3 --progress-bar -o "$2" "$1" || fail "could not download $1"
  }
  sha256() {
    if command -v sha256sum >/dev/null 2>&1; then
      sha256sum "$1" | awk '{print $1}'
    else
      shasum -a 256 "$1" | awk '{print $1}'
    fi
  }

  local os arch asset
  os=$(uname -s)
  arch=$(uname -m)
  case "$os" in
    Darwin)
      if [ "$arch" = "x86_64" ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || echo 0)" = "1" ]; then
        arch=arm64
      fi
      case "$arch" in
        arm64) asset=Skribly-mac-arm64.dmg ;;
        x86_64) asset=Skribly-mac-x64.dmg ;;
        *) fail "no macOS build for $arch" ;;
      esac
      ;;
    Linux)
      [ "$arch" = "x86_64" ] || fail "Skribly Agent for Linux is built for x86_64 only, this machine is $arch"
      ;;
    *) fail "this script is for macOS and Linux; on Windows run: irm https://agent.skribly.pl/install.ps1 | iex" ;;
  esac

  command -v curl >/dev/null 2>&1 || fail "curl is needed"

  local format="" sudo=""
  if [ "$os" = "Linux" ]; then
    format="${SKRIBLY_LINUX_FORMAT:-}"
    if [ -z "$format" ]; then
      if command -v apt-get >/dev/null 2>&1 && command -v dpkg >/dev/null 2>&1; then
        format=deb
      elif command -v dnf >/dev/null 2>&1 || command -v zypper >/dev/null 2>&1 || command -v yum >/dev/null 2>&1; then
        format=rpm
      else
        format=appimage
      fi
    fi
    if [ "$format" != "appimage" ] && [ "$(id -u)" != "0" ]; then
      if command -v sudo >/dev/null 2>&1 && { sudo -n true 2>/dev/null || [ -r /dev/tty ]; }; then
        sudo=sudo
        say "The $format package is installed system-wide with sudo. For a per-user install without sudo run:"
        say "  curl -fsSL https://agent.skribly.pl/install.sh | SKRIBLY_LINUX_FORMAT=appimage bash"
      else
        say "No root and no sudo: installing the AppImage for this user instead of the $format package."
        format=appimage
      fi
    fi
    case "$format" in
      deb) asset=Skribly-linux-amd64.deb ;;
      rpm) asset=Skribly-linux-x86_64.rpm ;;
      appimage) asset=Skribly-linux-x86_64.AppImage ;;
      *) fail "SKRIBLY_LINUX_FORMAT must be deb, rpm or appimage, not $format" ;;
    esac
  fi

  mount=""
  tmp=$(mktemp -d "${TMPDIR:-/tmp}/skribly-install.XXXXXX")
  cleanup() {
    if [ -n "${mount:-}" ]; then hdiutil detach -quiet "$mount" 2>/dev/null || true; fi
    if [ -n "${tmp:-}" ]; then rm -rf "$tmp"; fi
  }
  trap cleanup EXIT

  say "Downloading $asset from $base"
  fetch "$base/SHA256SUMS.txt" "$tmp/SHA256SUMS.txt"
  fetch "$base/$asset" "$tmp/$asset"

  local expected actual
  expected=$(awk -v name="$asset" '$2 == name {print $1}' "$tmp/SHA256SUMS.txt")
  [ -n "$expected" ] || fail "SHA256SUMS.txt has no line for $asset"
  actual=$(sha256 "$tmp/$asset")
  [ "$actual" = "$expected" ] || fail "SHA-256 of $asset is $actual, but SHA256SUMS.txt says $expected; nothing was installed"
  say "SHA-256 matches SHA256SUMS.txt: $actual"

  if [ "$os" = "Darwin" ]; then
    local dir="${SKRIBLY_APP_DIR:-}"
    if [ -z "$dir" ]; then
      if [ -w /Applications ]; then dir=/Applications; else dir="$HOME/Applications"; fi
    fi
    mkdir -p "$dir"
    local app="$dir/Skribly Agent.app"
    if pgrep -f "$app/Contents/MacOS/" >/dev/null 2>&1; then
      fail "Skribly Agent is running from $app; quit it and run the installer again"
    fi
    say "Opening the disk image"
    mount="$tmp/volume"
    mkdir -p "$mount"
    hdiutil attach -quiet -nobrowse -noautoopen -readonly -mountpoint "$mount" "$tmp/$asset"
    [ -d "$mount/Skribly Agent.app" ] || fail "the disk image holds no Skribly Agent.app"
    if [ -e "$app" ]; then
      say "Replacing the existing $app (your settings and data stay)"
      rm -rf "$app"
    fi
    say "Copying Skribly Agent.app to $dir"
    ditto "$mount/Skribly Agent.app" "$app"
    hdiutil detach -quiet "$mount"
    mount=""
    say "Removing the quarantine flag, so macOS shows no 'could not verify' dialog"
    xattr -dr com.apple.quarantine "$app" 2>/dev/null || true
    codesign --verify "$app" 2>/dev/null || fail "the code signature of $app does not verify; the copy is broken"
    say "Installed $app"
    say "Start it from Launchpad or Spotlight, or run: open \"$app\""
    return
  fi

  case "$format" in
    deb)
      chmod 755 "$tmp"
      chmod 644 "$tmp/$asset"
      say "Installing $asset with apt-get"
      $sudo apt-get install -y "$tmp/$asset"
      ;;
    rpm)
      chmod 755 "$tmp"
      chmod 644 "$tmp/$asset"
      if command -v dnf >/dev/null 2>&1; then
        say "Installing $asset with dnf"
        $sudo dnf install -y "$tmp/$asset"
      elif command -v zypper >/dev/null 2>&1; then
        say "Installing $asset with zypper"
        $sudo zypper --non-interactive install --allow-unsigned-rpm "$tmp/$asset"
      else
        say "Installing $asset with yum"
        $sudo yum install -y "$tmp/$asset"
      fi
      ;;
    appimage)
      local bin="${SKRIBLY_BIN_DIR:-$HOME/.local/bin}"
      local data="${XDG_DATA_HOME:-$HOME/.local/share}"
      local target="$bin/Skribly-Agent.AppImage"
      mkdir -p "$bin" "$data/applications" "$data/icons/hicolor/512x512/apps"
      say "Copying the AppImage to $target"
      install -m 755 "$tmp/$asset" "$target"
      if (cd "$tmp" && "$target" --appimage-extract .DirIcon >/dev/null 2>&1) && [ -f "$tmp/squashfs-root/.DirIcon" ]; then
        cp -L "$tmp/squashfs-root/.DirIcon" "$data/icons/hicolor/512x512/apps/skribly-agent.png"
      fi
      say "Adding the menu entry $data/applications/skribly-agent.desktop"
      cat >"$data/applications/skribly-agent.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Skribly Agent
Comment=Desktop IDE built around AI coding agents
Exec="$target" %U
Icon=skribly-agent
Terminal=false
Categories=Development;
MimeType=x-scheme-handler/skribly;x-scheme-handler/skryba;
StartupWMClass=Skribly Agent
EOF
      if command -v update-desktop-database >/dev/null 2>&1; then
        update-desktop-database "$data/applications" >/dev/null 2>&1 || true
      fi
      if ! { ldconfig -p 2>/dev/null || true; } | grep -q 'libfuse\.so\.2'; then
        say "Note: AppImages need FUSE 2 (libfuse.so.2), which this system does not seem to have."
        say "  Ubuntu 24.04: sudo apt install libfuse2t64; Debian/Ubuntu: sudo apt install libfuse2; Fedora: sudo dnf install fuse-libs"
        say "  Or start it without FUSE: \"$target\" --appimage-extract-and-run"
      fi
      case ":$PATH:" in
        *":$bin:"*) ;;
        *) say "Note: $bin is not in your PATH; the menu entry works either way." ;;
      esac
      say "Installed $target"
      ;;
  esac
  say "Start Skribly Agent from the applications menu."
}

skribly_install "$@"
