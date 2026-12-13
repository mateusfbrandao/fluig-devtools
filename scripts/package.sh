#!/usr/bin/env bash
#
# Empacota a extensão para a Chrome Web Store.
# O manifest do repositório não é alterado. A cópia do zip sai sem update_url
# e sem key, campos que a loja rejeita. O manifest.json fica na raiz do zip.
# JS, CSS e HTML da cópia saem compactados. Os nomes não são encurtados:
# os scripts compartilham o escopo global e uma função de um arquivo é chamada
# por outro.
#
# Uso, a partir de qualquer diretório:
#   ./scripts/package.sh [--skip-tests]
#
# Variáveis opcionais:
#   ESBUILD_VERSION  Versão do esbuild usada via npx (padrão: 0.25.0)
#
# Saída:
#   dist/pkg/                         pasta para carregar em chrome://extensions
#   dist/fluig-devtools-<versão>.zip  arquivo para enviar na loja

set -euo pipefail

skip_tests=0
for arg in "$@"; do
  case "$arg" in
    --skip-tests)
      skip_tests=1
      ;;
    -h|--help)
      sed -n '2,18p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "Opção desconhecida: $arg" >&2
      exit 1
      ;;
  esac
done

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIST="$ROOT/dist"
PKG="$DIST/pkg"
ESBUILD_VERSION="${ESBUILD_VERSION:-0.25.0}"

entrypoints=(
  manifest.json
  devtools.html
  panel.html
  css/panel.css
)

for file in "${entrypoints[@]}"; do
  if [[ ! -f "$ROOT/$file" ]]; then
    echo "Arquivo obrigatório ausente: $file" >&2
    exit 1
  fi
done

for cmd in python3 node zip unzip npx; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "$cmd é necessário para validar e gerar o pacote." >&2
    exit 1
  fi
done

# Extrai apenas os arquivos locais efetivamente referenciados por manifest.json,
# devtools.html, panel.html e css/panel.css (e quaisquer CSS/HTML encadeados).
mapfile -d '' packaged_files < <(
  python3 - "$ROOT" <<'PY'
from html.parser import HTMLParser
import json
import pathlib
import re
import sys

root = pathlib.Path(sys.argv[1]).resolve()
IGNORE_PREFIXES = (
    "http://",
    "https://",
    "//",
    "data:",
    "mailto:",
    "javascript:",
    "blob:",
    "about:",
    "chrome-extension:",
    "#",
)

CSS_STRING_OR_COMMENT_RE = re.compile(
    r'"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'|/\*[\s\S]*?\*/'
)
CSS_URL_RE = re.compile(
    r'url\(\s*(?:"([^"]+)"|\'([^\']+)\'|([^)\s]+))\s*\)',
    re.IGNORECASE,
)
CSS_IMPORT_RE = re.compile(
    r'@import\s+(?:url\(\s*)?(?:"([^"]+)"|\'([^\']+)\'|([^)\s;]+))',
    re.IGNORECASE,
)


def resolve_local_ref(base_dir: pathlib.Path, raw_ref: str, source_label: str) -> pathlib.Path | None:
    ref = (raw_ref or "").strip()
    if not ref or ref.startswith(IGNORE_PREFIXES):
        return None
    ref_path = ref.split("#", 1)[0].split("?", 1)[0].strip()
    if not ref_path:
        return None
    candidate = (root / ref_path.lstrip("/")) if ref_path.startswith("/") else (base_dir / ref_path)
    resolved = candidate.resolve()
    try:
        resolved.relative_to(root)
    except ValueError:
        sys.exit(f"Referência fora do repositório em {source_label}: {raw_ref}")
    if not resolved.is_file():
        sys.exit(f"Arquivo referenciado ausente em {source_label}: {raw_ref}")
    return resolved


class HtmlRefParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=False)
        self.refs: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag_l = tag.lower()
        for name, value in attrs:
            if value is None:
                continue
            attr_l = name.lower()
            if attr_l == "src":
                self.refs.append(value)
            elif attr_l == "href" and tag_l in ("link", "image", "use"):
                self.refs.append(value)
            elif attr_l == "srcset":
                for item in value.split(","):
                    part = item.strip().split()
                    if part:
                        self.refs.append(part[0])


def collect_manifest_refs(manifest_path: pathlib.Path) -> list[str]:
    data = json.loads(manifest_path.read_text(encoding="utf-8"))
    refs: list[str] = []

    def add_icon_value(val: object) -> None:
        if isinstance(val, str):
            refs.append(val)
        elif isinstance(val, dict):
            for item in val.values():
                if isinstance(item, str):
                    refs.append(item)

    if isinstance(data.get("devtools_page"), str):
        refs.append(data["devtools_page"])
    add_icon_value(data.get("icons"))

    for key in ("action", "browser_action", "page_action"):
        section = data.get(key)
        if isinstance(section, dict):
            add_icon_value(section.get("default_icon"))
            if isinstance(section.get("default_popup"), str):
                refs.append(section["default_popup"])

    if isinstance(data.get("options_page"), str):
        refs.append(data["options_page"])
    if isinstance(data.get("options_ui"), dict) and isinstance(data["options_ui"].get("page"), str):
        refs.append(data["options_ui"]["page"])
    if isinstance(data.get("side_panel"), dict) and isinstance(data["side_panel"].get("default_path"), str):
        refs.append(data["side_panel"]["default_path"])

    bg = data.get("background")
    if isinstance(bg, dict):
        if isinstance(bg.get("service_worker"), str):
            refs.append(bg["service_worker"])
        for item in bg.get("scripts") or []:
            if isinstance(item, str):
                refs.append(item)

    for cs in data.get("content_scripts") or []:
        if isinstance(cs, dict):
            for field in ("js", "css"):
                for item in cs.get(field) or []:
                    if isinstance(item, str):
                        refs.append(item)

    for war in data.get("web_accessible_resources") or []:
        if isinstance(war, str):
            refs.append(war)
        elif isinstance(war, dict):
            for item in war.get("resources") or []:
                if isinstance(item, str):
                    refs.append(item)

    return refs


def collect_css_refs(css_path: pathlib.Path) -> list[str]:
    raw = css_path.read_text(encoding="utf-8")
    stripped = CSS_STRING_OR_COMMENT_RE.sub(
        lambda m: " " if m.group(0).startswith("/*") else m.group(0),
        raw,
    )
    refs: list[str] = []
    for regex in (CSS_IMPORT_RE, CSS_URL_RE):
        for match in regex.finditer(stripped):
            ref = next((g for g in match.groups() if g is not None), "")
            if ref:
                refs.append(ref)
    return refs


collected: set[pathlib.Path] = set()
html_queue: list[pathlib.Path] = []
css_queue: list[pathlib.Path] = []
seen_html: set[pathlib.Path] = set()
seen_css: set[pathlib.Path] = set()


def enqueue_file(path: pathlib.Path) -> None:
    collected.add(path)
    suffix = path.suffix.lower()
    if suffix in (".html", ".htm") and path not in seen_html:
        html_queue.append(path)
    elif suffix == ".css" and path not in seen_css:
        css_queue.append(path)


for seed in ("manifest.json", "devtools.html", "panel.html", "css/panel.css"):
    seed_path = resolve_local_ref(root, seed, "entrypoints")
    if seed_path is not None:
        enqueue_file(seed_path)

manifest_path = (root / "manifest.json").resolve()
for ref in collect_manifest_refs(manifest_path):
    target = resolve_local_ref(root, ref, "manifest.json")
    if target is not None:
        enqueue_file(target)

while html_queue or css_queue:
    while html_queue:
        html_path = html_queue.pop(0)
        if html_path in seen_html:
            continue
        seen_html.add(html_path)
        parser = HtmlRefParser()
        parser.feed(html_path.read_text(encoding="utf-8"))
        parser.close()
        rel_html = html_path.relative_to(root).as_posix()
        for ref in parser.refs:
            target = resolve_local_ref(html_path.parent, ref, rel_html)
            if target is not None:
                enqueue_file(target)

    while css_queue:
        css_path = css_queue.pop(0)
        if css_path in seen_css:
            continue
        seen_css.add(css_path)
        rel_css = css_path.relative_to(root).as_posix()
        for ref in collect_css_refs(css_path):
            target = resolve_local_ref(css_path.parent, ref, rel_css)
            if target is not None:
                enqueue_file(target)

rel_paths = sorted(p.relative_to(root).as_posix() for p in collected)
for rel in rel_paths:
    sys.stdout.buffer.write(rel.encode("utf-8") + b"\0")
PY
)

if [[ ${#packaged_files[@]} -eq 0 ]]; then
  echo "Nenhum arquivo selecionado para empacotamento." >&2
  exit 1
fi

for rel in "${packaged_files[@]}"; do
  if [[ "$rel" == *.js ]]; then
    node --check "$ROOT/$rel"
  fi
done

shopt -s nullglob
test_files=("$ROOT"/tests/*.test.js)
shopt -u nullglob
if [[ "$skip_tests" -eq 0 && ${#test_files[@]} -gt 0 ]]; then
  node --test "${test_files[@]}"
elif [[ "$skip_tests" -eq 1 ]]; then
  echo "Pulando testes (--skip-tests)."
fi

rm -rf "$PKG"
mkdir -p "$PKG"

for rel in "${packaged_files[@]}"; do
  mkdir -p "$PKG/$(dirname "$rel")"
  cp "$ROOT/$rel" "$PKG/$rel"
done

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
npx --yes "esbuild@${ESBUILD_VERSION}" "${sources[@]}" --minify-whitespace --allow-overwrite --outbase="$PKG" --outdir="$PKG" >/dev/null

# Remove comentários HTML e indentação/quebras entre tags fora de atributos e de
# tags sensíveis (<pre>, <textarea>, <script>, <style>), preservando atributos e conteúdo.
python3 - "$PKG" <<'PY'
import pathlib
import re
import sys

SENSITIVE_TAGS = {"pre", "textarea", "script", "style"}
TAG_NAME_RE = re.compile(r"<\s*([A-Za-z][A-Za-z0-9:-]*)(?=[\s/>])")


def find_tag_end(text: str, start: int) -> int:
    quote: str | None = None
    i = start + 1
    n = len(text)
    while i < n:
        ch = text[i]
        if quote is not None:
            if ch == quote:
                quote = None
        else:
            if ch in ('"', "'"):
                quote = ch
            elif ch == ">":
                return i
        i += 1
    return n - 1


def find_closing_tag_end(text: str, start: int, tag_name: str) -> int:
    close_re = re.compile(rf"</\s*{re.escape(tag_name)}\s*>", re.IGNORECASE)
    if tag_name != "pre":
        match = close_re.search(text, start)
        return match.end() if match else len(text)

    open_re = re.compile(r"<\s*pre(?=[\s/>])", re.IGNORECASE)
    depth = 1
    pos = start
    n = len(text)
    while pos < n and depth > 0:
        next_close = close_re.search(text, pos)
        if not next_close:
            return n
        next_open = open_re.search(text, pos, next_close.start())
        if next_open:
            tag_end = find_tag_end(text, next_open.start())
            if not text[next_open.start() : tag_end + 1].rstrip()[:-1].rstrip().endswith("/"):
                depth += 1
            pos = tag_end + 1
        else:
            depth -= 1
            pos = next_close.end()
    return pos


def clean_text_segment(seg: str) -> str:
    if not seg:
        return ""
    if not seg.strip():
        return "" if ("\n" in seg or "\r" in seg) else " "
    return re.sub(r"\s+", " ", seg)


def clean_html(text: str) -> str:
    out: list[str] = []
    i = 0
    n = len(text)
    text_start = 0

    while i < n:
        lt = text.find("<", i)
        if lt == -1:
            break

        if lt > text_start:
            out.append(clean_text_segment(text[text_start:lt]))

        if text.startswith("<!--", lt):
            end = text.find("-->", lt + 4)
            i = (end + 3) if end != -1 else n
            text_start = i
            continue

        if text[lt : lt + 2] in ("<!", "<?"):
            end = find_tag_end(text, lt)
            out.append(text[lt : end + 1])
            i = end + 1
            text_start = i
            continue

        if text.startswith("</", lt):
            end = find_tag_end(text, lt)
            out.append(text[lt : end + 1])
            i = end + 1
            text_start = i
            continue

        tag_match = TAG_NAME_RE.match(text, lt)
        if not tag_match:
            out.append("<")
            i = lt + 1
            text_start = i
            continue

        tag_name = tag_match.group(1).lower()
        tag_end = find_tag_end(text, lt)
        open_tag = text[lt : tag_end + 1]
        out.append(open_tag)

        is_self_closing = open_tag.rstrip()[:-1].rstrip().endswith("/")
        if tag_name in SENSITIVE_TAGS and not is_self_closing:
            block_end = find_closing_tag_end(text, tag_end + 1, tag_name)
            out.append(text[tag_end + 1 : block_end])
            i = block_end
        else:
            i = tag_end + 1
        text_start = i

    if text_start < n:
        out.append(clean_text_segment(text[text_start:n]))

    return "".join(out).strip() + "\n"


root = pathlib.Path(sys.argv[1])
for path in sorted(root.rglob("*.html")):
    text = path.read_text(encoding="utf-8")
    path.write_text(clean_html(text), encoding="utf-8")
PY

while IFS= read -r -d '' js_file; do
  node --check "$js_file"
done < <(find "$PKG" -type f -name '*.js' -print0)

zip_path="$DIST/fluig-devtools-$version.zip"
rm -f "$zip_path"
(cd "$PKG" && zip -qr "$zip_path" .)

if ! unzip -Z1 "$zip_path" | grep -qx "manifest.json"; then
  echo "O zip foi gerado sem manifest.json na raiz." >&2
  exit 1
fi

echo "Pacote: $zip_path"
echo "Pasta para testar em chrome://extensions: $PKG"
