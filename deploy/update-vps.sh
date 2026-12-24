#!/usr/bin/env bash
# Jalankan dari /opt/kasir-buket setelah git fetch commit rilis.
# git show FETCH_HEAD:deploy/update-vps.sh | bash -s -- SHA256_ARSIP_WEB
set -Eeuo pipefail
upgrade() {
  local version=1.22.0 service=kasir-buket localurl=http://127.0.0.1:8080
  local target old work digest=$1
  [[ "$digest" =~ ^[a-f0-9]{64}$ ]] || { echo 'Periksa SHA256 paket web.'; return 1; }
  cd /opt/kasir-buket
  [[ "$(systemctl show -p WorkingDirectory --value "$service")" = "$PWD/server" ]]
  systemctl is-active --quiet "$service"
  exec 9>/run/lock/kasir-buket-deploy.lock
  flock -n 9 || { echo 'Pembaruan lain masih berjalan.'; return 1; }
  target=$(git rev-parse --verify 'FETCH_HEAD^{commit}')
  old=$(git rev-parse HEAD)
  git merge-base --is-ancestor "$old" "$target" || { echo 'Cabang server berbeda. Pemasangan dihentikan.'; return 1; }
  git diff --quiet HEAD && git diff --cached --quiet || { echo 'Ada perubahan lokal. Pemasangan dihentikan.'; return 1; }
  [[ -f app/dist/index.html && ! -L app/dist && ! -L server/src ]]
  work=$(mktemp -d /opt/kasir-backup.XXXXXXXX)
  echo "Cadangan aplikasi di $work"
  echo "$old" > "$work/commit"
  curl -fsSL --retry 3 --max-time 120 "https://github.com/givanorh/kasir-buket/releases/download/v$version/kasir-buket-web-v$version.tar.gz" -o "$work/web.tgz"
  echo "$digest  $work/web.tgz" | sha256sum -c -
  tar --no-same-owner -xzf "$work/web.tgz" -C "$work"
  mkdir "$work/source"
  git archive "$target" server/src server/package.json | tar -xf - -C "$work/source"
  diff -qr "$work/source/server" "$work/server"
  [[ -s "$work/app/dist/index.html" && -d "$work/app/dist/assets" ]]
  node --check "$work/server/src/index.js"
  tar -czf "$work/backup.tgz" app/dist server/src server/package.json
  tar -dzf "$work/backup.tgz"
  # Pertahankan aset dengan nama lama untuk tablet yang belum dimuat ulang.
  cp -an app/dist/assets/. "$work/app/dist/assets/"
  chmod -R a+rX "$work/app/dist"
  curl -fsS "$localurl/api/health" -o "$work/before.json"
  node -e 'const h=require(process.argv[1]);if(!h.ok||h.needsSetup||!h.instanceId||!["1.21.0","1.22.0"].includes(h.version))process.exit(1)' "$work/before.json"
  rollback() {
    trap - ERR INT TERM
    echo "Pemasangan gagal. Memulihkan aplikasi dari $work" >&2
    if [[ -d "$work/previous" ]]; then
      if [[ -d app/dist ]]; then mv -T app/dist "$work/failed"; fi
      mv -T "$work/previous" app/dist
    fi
    if [[ "$(git rev-parse HEAD)" != "$old" ]]; then git switch --detach "$old"; fi
    systemctl restart "$service"
    exit 1
  }
  trap rollback ERR INT TERM
  git merge --ff-only --quiet "$target"
  mv -T app/dist "$work/previous"
  mv -T "$work/app/dist" app/dist
  systemctl restart "$service"
  curl -fsS --retry 8 --retry-delay 1 --retry-connrefused --max-time 5 "$localurl/api/health" -o "$work/after.json"
  node -e 'const [a,b]=process.argv.slice(1).map(x=>require(x));if(!b.ok||b.needsSetup||b.version!=="1.22.0"||a.instanceId!==b.instanceId)process.exit(1)' "$work/before.json" "$work/after.json"
  curl -fsS "$localurl/" | cmp - app/dist/index.html
  systemctl is-active --quiet "$service"
  trap - ERR INT TERM
  echo "Server lokal v$version aktif."
  curl -fsS --max-time 15 -H 'Cache-Control: no-cache' "https://kasir.zivdec.io/?check=$target" | cmp - app/dist/index.html
  echo "Web kasir.zivdec.io v$version sudah terpasang."
}
upgrade "$@"
