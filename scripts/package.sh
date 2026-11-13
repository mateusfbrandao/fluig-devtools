#!/usr/bin/env bash
#
# Empacota a extensão para a Chrome Web Store.
# O manifest do repositório não é alterado. A cópia do zip sai sem update_url
# e sem key, campos que a loja rejeita. O manifest.json fica na raiz do zip.
# JS, CSS e HTML da cópia saem em uma linha. Os nomes não são encurtados:
# os scripts compartilham o escopo global e uma função de um arquivo é chamada
# por outro.
#
# Uso, a partir de qualquer diretório:
#   ./scripts/package.sh
#
# Saída:
#   dist/pkg/                         pasta para carregar em chrome://extensions
#   dist/fluig-devtools-<versão>.zip  arquivo para enviar na loja

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIST="$ROOT/dist"
PKG="$DIST/pkg"

required=(
  manifest.json
  devtools.html
  devtools.js
  panel.html
  css/panel.css
  icons/icon16.png
  icons/icon48.png
  icons/icon128.png
)

for file in "${required[@]}"; do
  if [[ ! -f "$ROOT/$file" ]]; then
    echo "Arquivo obrigatório ausente: $file" >&2
    exit 1
  fi
done

if ! command -v python3 >/dev/null 2>&1; then
  echo "python3 é necessário para ajustar o manifest do pacote." >&2
  exit 1
fi

if ! command -v zip >/dev/null 2>&1; then
  echo "zip é necessário para gerar o pacote." >&2
  exit 1
fi

if ! command -v npx >/dev/null 2>&1; then
  echo "npx é necessário para minificar JS e CSS." >&2
  exit 1
fi

rm -rf "$PKG"
mkdir -p "$PKG"

cp "$ROOT/manifest.json" "$ROOT/devtools.html" "$ROOT/devtools.js" "$ROOT/panel.html" "$PKG/"
cp -r "$ROOT/css" "$ROOT/js" "$ROOT/icons" "$PKG/"

version="$(
  python3 - "$PKG/manifest.json" <<'PY'
import json
import sys

path = sys.argv[1]
with open(path, encoding="utf-8") as handle:
    data = json.load(handle)

version = str(data.get("version") or "").strip()
if not version:
    sys.exit("O manifest não tem version.")

data.pop("update_url", None)
data.pop("key", None)

with open(path, "w", encoding="utf-8") as handle:
    json.dump(data, handle, ensure_ascii=False, separators=(",", ":"))
    handle.write("\n")

print(version)
PY
)"

mapfile -d '' sources < <(find "$PKG" -type f \( -name '*.js' -o -name '*.css' \) -print0)
npx --yes esbuild "${sources[@]}" --minify-whitespace --allow-overwrite --outbase="$PKG" --outdir="$PKG" >/dev/null

python3 - "$PKG" <<'PY'
import pathlib
import re
import sys

root = pathlib.Path(sys.argv[1])
for path in root.rglob("*.html"):
    text = path.read_text(encoding="utf-8")
    path.write_text(re.sub(r"\s+", " ", text).strip() + "\n", encoding="utf-8")
PY

zip_path="$DIST/fluig-devtools-$version.zip"
rm -f "$zip_path"
(cd "$PKG" && zip -qr "$zip_path" .)

if ! unzip -Z1 "$zip_path" | grep -qx "manifest.json"; then
  echo "O zip foi gerado sem manifest.json na raiz." >&2
  exit 1
fi

echo "Pacote: $zip_path"
echo "Pasta para testar em chrome://extensions: $PKG"
