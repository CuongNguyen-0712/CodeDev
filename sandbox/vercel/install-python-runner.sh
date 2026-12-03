#!/bin/sh
# Run as root from the directory containing the reviewed runner artifacts.
set -eu
owner=${1:?sandbox service user required}
python=${2:?absolute Python interpreter path required}
test "$(id -u)" = 0
test "$(id -u "$owner")" -ne 0
"$python" -I -c 'import sys; assert sys.version_info[:2] == (3, 13)'
/usr/local/bin/node -e 'process.exit(process.versions.node.split(".")[0] === "24" ? 0 : 1)'
for tool in /usr/bin/prlimit /usr/bin/pgrep /usr/bin/find; do test -x "$tool"; done
install -d -o root -g root -m 0755 /opt/codedev
install -d -o "$owner" -g "$(id -gn "$owner")" -m 0700 /vercel/jobs
install -d -o root -g root -m 0711 /work
for i in 1 2 3 4; do
    slot="run0$i"
    if ! id "$slot" >/dev/null 2>&1; then
        useradd --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin --uid "200$i" --user-group "$slot"
    fi
    test "$(id -u "$slot")" = "200$i"
    test "$(id -Gn "$slot")" = "$slot"
done
install -o root -g root -m 0755 run-job /opt/codedev/run-job
install -o root -g root -m 0644 selftest.mjs /opt/codedev/selftest.mjs
ln -sfn "$python" /opt/codedev/python3
