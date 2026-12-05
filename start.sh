#!/bin/bash
# AICoE ProjectNest launcher
cd "$(dirname "$0")"
export AICOE_PORT=${AICOE_PORT:-8084}        # <-- change to 8083 here if you prefer
exec python3 app.py
