#!/usr/bin/env bash
# Start the backend, which also serves the built UI from dist/ on the same port.
set -euo pipefail

export SWARM_API_HOST="0.0.0.0"
export SWARM_API_PORT="${PORT:-8787}"
# Visitors reach the app through the host's proxy; trust its X-Forwarded-For so
# the per-visitor rate limit sees real addresses instead of one shared proxy IP.
export FORWARDED_ALLOW_IPS="${FORWARDED_ALLOW_IPS:-*}"
# Free instances have a fraction of one CPU and 512 MB; one sweep worker fits.
export SWARM_SWEEP_WORKERS="${SWARM_SWEEP_WORKERS:-1}"

cd python
exec .venv/bin/python -m api
