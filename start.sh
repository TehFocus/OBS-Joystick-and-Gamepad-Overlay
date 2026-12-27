#!/bin/sh
# Starts Stick Overlay on Linux and Mac.
cd "$(dirname "$0")" || exit 1
python=python3
if [ "$(uname)" = "Darwin" ]; then
  # Reading controllers on a Mac needs one package. It stays inside this folder.
  if [ ! -x .venv/bin/python ]; then
    python3 -m venv .venv || exit 1
  fi
  python=.venv/bin/python
  "$python" -c "import pygame" 2>/dev/null || "$python" -m pip install pygame-ce || exit 1
fi
exec "$python" stick_overlay.py "$@"
