#!/usr/bin/env bash
# Build the whole site for production: the UI into dist/, the backend into python/.venv.
set -euo pipefail

npm ci
npm run build

cd python
python3 -m venv .venv
.venv/bin/pip install --upgrade pip
.venv/bin/pip install -e ".[api]"
