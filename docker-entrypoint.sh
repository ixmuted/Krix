#!/bin/sh
set -e

# Harden /proc visibility so per-user sandbox UIDs cannot inspect other users' processes in ps.
# Succeeds on Docker/VPS hosts with CAP_SYS_ADMIN; gracefully skips on restricted PaaS runtimes.
if [ "$(id -u)" = "0" ] && [ "${SANDBOX_HIDEPID:-true}" != "false" ]; then
  if mount -o remount,hidepid=2 /proc 2>/dev/null || mount -o remount,hidepid=invisible /proc 2>/dev/null; then
    echo "[krix] /proc remounted with hidepid=2 (cross-user process visibility disabled)"
  else
    echo "[krix] /proc hidepid=2 remount skipped (container runtime does not allow /proc remount)"
  fi
fi

exec "$@"
