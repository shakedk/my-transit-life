#!/usr/bin/env bash
# Installs the exact native tools the checks need, verified by SHA-256:
#   gitleaks (secret scanner: commit hook and CI)
#   zizmor (GitHub Actions workflow linter)
# Usage: scripts/install-tools.sh                  # both, into ~/.local/bin
#        scripts/install-tools.sh gitleaks         # only the ones named
#        TOOLS_BIN=/some/bin scripts/install-tools.sh
# Supported: macOS arm64, Linux x86_64. No sudo needed.
# Versions and checksums are the ones transit-braid pins (github.com/shakedk/transit-braid).
set -euo pipefail

GITLEAKS_VERSION=8.30.1
ZIZMOR_VERSION=1.32.0

ALL_TOOLS=(gitleaks zizmor)
if [[ $# -eq 0 ]]; then
  set -- "${ALL_TOOLS[@]}"
fi
for tool in "$@"; do
  case " ${ALL_TOOLS[*]} " in
    *" $tool "*) ;;
    *)
      echo "Unknown tool '$tool'. Known: ${ALL_TOOLS[*]}" >&2
      exit 1
      ;;
  esac
done
SELECTED=" $* "
wanted() { [[ "$SELECTED" == *" $1 "* ]]; }

TOOLS_HOME="${TOOLS_HOME:-$HOME/.local/share/transit-life-tools}"
TOOLS_BIN="${TOOLS_BIN:-$HOME/.local/bin}"

case "$(uname -s)-$(uname -m)" in
  Darwin-arm64)
    GL_PLATFORM=darwin_arm64
    GL_SHA=b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5
    ZZ_TRIPLE=aarch64-apple-darwin
    ZZ_SHA=6efed18c4539a663fd3c851a2be9533fd8456c4e646d9416206da059154a0d3c
    ;;
  Linux-x86_64)
    GL_PLATFORM=linux_x64
    GL_SHA=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb
    ZZ_TRIPLE=x86_64-unknown-linux-gnu
    ZZ_SHA=bb110cc765eca9cd7efb2e284a956be5974c60027b0970f16397d86208a9957b
    ;;
  *)
    echo "Unsupported platform $(uname -s)-$(uname -m). Install gitleaks $GITLEAKS_VERSION and" >&2
    echo "zizmor $ZIZMOR_VERSION by hand." >&2
    exit 1
    ;;
esac

mkdir -p "$TOOLS_HOME" "$TOOLS_BIN"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# fetch <url> <expected sha256> <file>
fetch() {
  curl -fsSL --proto '=https' --tlsv1.2 -o "$TMP/$3" "$1"
  local actual
  actual=$(shasum -a 256 "$TMP/$3" | cut -d' ' -f1)
  if [[ "$actual" != "$2" ]]; then
    echo "Checksum mismatch for $3: expected $2, got $actual" >&2
    exit 1
  fi
}

have() { command -v "$1" >/dev/null 2>&1 && "$1" --version 2>/dev/null | grep -q "$2"; }

if ! wanted gitleaks; then
  :
elif have gitleaks "$GITLEAKS_VERSION"; then
  echo "gitleaks $GITLEAKS_VERSION already installed"
else
  fetch "https://github.com/gitleaks/gitleaks/releases/download/v$GITLEAKS_VERSION/gitleaks_${GITLEAKS_VERSION}_$GL_PLATFORM.tar.gz" "$GL_SHA" gl.tar.gz
  mkdir -p "$TOOLS_HOME/gitleaks-$GITLEAKS_VERSION" && tar -xzf "$TMP/gl.tar.gz" -C "$TOOLS_HOME/gitleaks-$GITLEAKS_VERSION"
  ln -sf "$TOOLS_HOME/gitleaks-$GITLEAKS_VERSION/gitleaks" "$TOOLS_BIN/gitleaks"
  echo "installed gitleaks $GITLEAKS_VERSION"
fi

if ! wanted zizmor; then
  :
elif have zizmor "$ZIZMOR_VERSION"; then
  echo "zizmor $ZIZMOR_VERSION already installed"
else
  fetch "https://github.com/zizmorcore/zizmor/releases/download/v$ZIZMOR_VERSION/zizmor-$ZZ_TRIPLE.tar.gz" "$ZZ_SHA" zz.tar.gz
  mkdir -p "$TOOLS_HOME/zizmor-$ZIZMOR_VERSION" && tar -xzf "$TMP/zz.tar.gz" -C "$TOOLS_HOME/zizmor-$ZIZMOR_VERSION"
  ln -sf "$TOOLS_HOME/zizmor-$ZIZMOR_VERSION/zizmor" "$TOOLS_BIN/zizmor"
  echo "installed zizmor $ZIZMOR_VERSION"
fi

case ":$PATH:" in
  *":$TOOLS_BIN:"*) ;;
  *) echo "Note: add $TOOLS_BIN to your PATH." ;;
esac
