from __future__ import annotations

import configparser
import copy
import hashlib
import io
import json
import os
import secrets
import shutil
import tempfile
import threading
from datetime import datetime
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from .library import Library, parse, inventory

LOCK = threading.RLock()
ASSETS = {
    "index.html",
    "icons.svg",
    "mark.svg",
    "style.css",
    "settings-ui.js",
    "app.js",
    "editor.js",
    "workspace.js",
    "visualizations.js",
    "templates.js",
    "graph.js",
    "welcome.svg",
    "dialogs.css",
}


def atomic_write(path, text, staging=None, expected=None):
    fd, tmp = tempfile.mkstemp(prefix=".cerebro-", dir=staging or path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as stream:
            stream.write(text)
            stream.flush()
            os.fsync(stream.fileno())
        if expected is not None and version(path.read_bytes()) != expected:
            raise ValueError("O arquivo mudou durante a gravação. Compare novamente.")
        os.replace(tmp, path)
    finally:
        Path(tmp).unlink(missing_ok=True)


def save_config(path, cfg):
    stream = io.StringIO()
    cfg.write(stream)
    atomic_write(path, stream.getvalue())


def load_config(path: Path):
    cfg = configparser.ConfigParser(interpolation=None)
    if not path.exists():
        cfg["app"] = {"vault": ""}
        cfg["settings"] = {"preferences": "{}", "views": "null"}
        save_config(path, cfg)
    with path.open(encoding="utf-8-sig") as file:
        cfg.read_file(file)
    if "app" not in cfg:
        raise ValueError("Falta a seção [app] no config.ini")
    if "settings" not in cfg:
        cfg.add_section("settings")
    return cfg


def version(raw):
    return hashlib.sha256(raw).hexdigest()


def checked(root, rel, note=True):
    parts = rel.replace("\\", "/").split("/")
    p = root
    for name in parts:
        if (
            not name
            or name.startswith(".")
            or name.endswith((" ", "."))
            or any(c in '<>:"|?*' or ord(c) < 32 for c in name)
            or Path(name).is_reserved()
        ):
            raise ValueError("Nome ou caminho inválido.")
        p = p / name
        if p.is_symlink() or (
            p.exists() and getattr(p.lstat(), "st_file_attributes", 0) & 1024
        ):
            raise ValueError("O caminho contém um atalho ou junção.")
    if not p.resolve().is_relative_to(root) or note and p.suffix.lower() != ".md":
        raise ValueError("Escolha um arquivo Markdown dentro do cérebro.")
    return p


def validate_folder(raw, app, create=False):
    if not raw.strip():
        raise ValueError("Escolha a pasta do cérebro.")
    path = Path(raw.strip()).expanduser()
    if not path.is_absolute():
        raise ValueError("Informe o caminho completo da pasta.")
    p = path.resolve()
    if p == p.parent or app.is_relative_to(p):
        raise ValueError("Escolha uma subpasta separada dos arquivos do programa.")
    if create:
        p.mkdir(parents=True, exist_ok=True)
    if not p.is_dir() or not os.access(p, os.R_OK):
        raise ValueError("A pasta está indisponível ou sem acesso de leitura.")
    return p


def update_cache(lib):
    path = lib.root.parent / "data.json"
    if not os.access(path.parent, os.W_OK):
        raise PermissionError("Pasta pai sem permissão para gravar data.json.")
    data = {}
    if path.is_symlink():
        raise ValueError("O data.json é um atalho.")
    if path.exists():
        data = json.loads(path.read_text(encoding="utf-8-sig"))
        if not isinstance(data, dict) or not (
            "graph_index" in data or "version" in data and "shortcuts" in data
        ):
            raise ValueError(
                "Já existe um data.json de origem desconhecida. Arquivo preservado."
            )
    previous = data.get("graph_index", {})
    if not isinstance(previous, dict):
        raise ValueError("Índice inválido no data.json. Arquivo preservado.")
    key = lib.root.name
    if data.get("vault") == key and all(
        previous.get(k) == lib.graph[k] for k in ("edges", "nodes", "signature")
    ):
        return
    others = data.setdefault("other_graphs", {})
    if not isinstance(others, dict):
        raise ValueError("Formato de data.json desconhecido.")
    if data.get("vault") and data["vault"] != key:
        others[data["vault"]] = previous
    others.pop(key, None)
    data.update(version=2, graph_index=lib.graph, vault=key)
    atomic_write(path, json.dumps(data, ensure_ascii=False, indent=2))


def read_note(p):
    raw = p.read_bytes()
    return {
        "content": raw.decode("utf-8-sig").replace("\r\n", "\n"),
        "rev": version(raw),
    }


def create_note(root, rel, content):
    p = checked(root, rel)
    p.parent.mkdir(parents=True, exist_ok=True)
    with p.open("x", encoding="utf-8", newline="\n") as f:
        f.write(content)
    return {"rev": version(content.encode())}


def backup_dir(root):
    base = (
        Path(os.environ.get("LOCALAPPDATA", tempfile.gettempdir()))
        / "Cerebro"
        / "Recuperacao"
    )
    if base.resolve().is_relative_to(root):
        raise ValueError("A pasta de recuperação deve ficar fora do cérebro.")
    return base / version(str(root).encode())[:16]


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def send_bytes(self, content, mime, code=200):
        self.send_response(code)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src-attr 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        )
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self):
        self.handle_request(False)

    def do_POST(self):
        self.handle_request(True)

    def handle_request(self, write):
        url = urlsplit(self.path)
        host = f"127.0.0.1:{self.server.server_port}"
        if (
            self.headers.get("Host") != host
            or self.headers.get("Origin", "http://" + host) != "http://" + host
        ):
            return self.send_error(403)
        if not write and not url.path.startswith("/api/"):
            asset = url.path[1:] or "index.html"
            if asset not in ASSETS:
                return self.send_error(404)
            raw = (self.server.resources / "frontend" / asset).read_bytes()
            if asset == "index.html":
                raw = raw.replace(b"__SESSION__", self.server.token.encode())
            return self.send_bytes(
                raw,
                {
                    ".js": "application/javascript",
                    ".css": "text/css",
                    ".svg": "image/svg+xml",
                    ".html": "text/html",
                }[Path(asset).suffix],
            )
        if not secrets.compare_digest(
            self.headers.get("X-Session", ""), self.server.token
        ):
            return self.send_error(403)
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 <= size <= 32000000:
                raise ValueError("Envio maior que 32 MB.")
            args = (
                json.loads(self.rfile.read(size))
                if write
                else {k: v[0] for k, v in parse_qs(url.query).items()}
            )
            with LOCK:
                result = self.dispatch(url.path, args, write)
                raw = json.dumps(result, ensure_ascii=False).encode()
            code = 200
        except Exception as e:
            raw, code = json.dumps({"error": str(e)}).encode(), 400
        self.send_bytes(raw, "application/json", code)

    def settings(self):
        result = {}
        for k, v in self.server.config["settings"].items():
            try:
                result[k] = json.loads(v)
            except ValueError:
                continue
        active = self.server.config["app"].get("vault", "")
        paths = result.get("vaults", [])
        if active and Path(active) not in map(Path, paths):
            paths = [active, *paths]
        result["vaults"] = paths
        return result

    def configure(self, updates, root=None):
        cfg = copy.deepcopy(self.server.config)
        if root:
            cfg["app"]["vault"] = str(root)
        for key in ("preferences", "views", "workspace", "keys", "vaults"):
            if key in updates:
                cfg["settings"][key] = json.dumps(updates[key], ensure_ascii=False)
        save_config(self.server.app_dir / "config.ini", cfg)
        self.server.config = cfg

    def dispatch(self, route, args, write):
        server = self.server
        if write and route == "/api/preferences":
            self.configure(args)
            return {}
        if write and route == "/api/registry":
            paths = self.settings()["vaults"]
            if args.get("remove"):
                target = Path(args["path"])
                if target == Path(server.config["app"].get("vault", "")):
                    raise ValueError("Abra outro vault antes de remover este cadastro.")
                paths = [p for p in paths if Path(p) != target]
            else:
                target = validate_folder(args["path"], server.app_dir)
                if target not in map(Path, paths):
                    paths.append(str(target))
            self.configure({"vaults": paths})
            return {"vaults": paths}
        if write and route == "/api/vault":
            p = validate_folder(args["path"], server.app_dir, not args.get("registered"))
            if not os.access(p.parent, os.W_OK) or not os.access(p, os.W_OK):
                raise PermissionError(
                    "Verifique as permissões da pasta e da pasta pai para criar data.json."
                )
            paths = self.settings()["vaults"]
            if p not in map(Path, paths):
                paths.append(str(p))
            self.configure({"vaults": paths}, p)
            server.library = None
            server.undo = None
            return {}
        if route == "/api/settings" and not write:
            return self.settings()
        configured = server.config["app"].get("vault", "")
        try:
            root = validate_folder(configured, server.app_dir)
        except (OSError, ValueError) as error:
            if route == "/api/state":
                return dict(
                    valid=False,
                    vault=configured,
                    warning=str(error),
                    docs=[],
                    dirs={},
                    issues=[],
                )
            raise
        if write and args.get("vault") != str(root):
            raise ValueError("O cérebro mudou. Reabra a nota.")
        if (
            getattr(server, "library", None) is None
            or server.library.root != root
            or route == "/api/state"
            and args.get("rebuild")
        ):
            server.library = Library(root)
        lib = server.library
        if route == "/api/state":
            changed = lib.scan()
            warning = ""
            if changed or not (root.parent / "data.json").exists():
                try:
                    update_cache(lib)
                except (OSError, ValueError) as exc:
                    warning = f"Índice somente em memória. {exc}"
                lib.warning = warning
            return dict(
                valid=True,
                vault=str(root),
                docs=list(lib.docs.values()),
                graph=lib.graph,
                dirs=lib.dirs,
                created=lib.created,
                issues=lib.issues,
                ambiguous=lib.ambiguous,
                warning=lib.warning,
                engine="SQLite FTS5" if lib.db else "Busca em memória",
                undo=bool(getattr(server, "undo", None)),
            )
        if route == "/api/search" and not write:
            return lib.search(args.get("q", ""), args.get("sort"))
        if route == "/api/note" and not write:
            return read_note(checked(root, args["path"]))
        if not write:
            raise ValueError("Rota inexistente")
        if route == "/api/preview":
            return {
                "html": parse(args["path"], args["content"], True),
                "info": parse(args["path"], args["content"]),
            }
        if route == "/api/note":
            p = checked(root, args["path"])
            if not args.get("rev"):
                return create_note(root, args["path"], args["content"])
            if not p.exists():
                return {"conflict": True, "content": "", "rev": None}
            raw = p.read_bytes()
            if version(raw) != args["rev"]:
                return {"conflict": True, **read_note(p)}
            content = args["content"].replace("\r\n", "\n")
            if b"\r\n" in raw:
                content = content.replace("\n", "\r\n")
            if raw.startswith(b"\xef\xbb\xbf"):
                content = "\ufeff" + content
            atomic_write(p, content, root.parent, args["rev"])
            return {"rev": version(content.encode())}
        if route == "/api/folder":
            checked(root, args["path"], False).mkdir(parents=True)
            return {}
        if route == "/api/undo":
            if not getattr(server, "undo", None):
                raise ValueError("Não há ação para desfazer.")
            dest, old, deleted = server.undo
            origin = dest if deleted else checked(root, dest, False)
            target = checked(root, old, False)
            if target.exists():
                raise ValueError("O nome anterior já está em uso.")
            shutil.move(origin, target)
            server.undo = None
            return {"path": old, "from": None if deleted else dest}
        if route == "/api/move":
            old, dest = args["path"], args.get("dest")
            src = checked(root, old, False)
            folder = src.is_dir()
            if folder and inventory_issues(src):
                raise ValueError(
                    "A pasta contém itens incompatíveis. Consulte o diagnóstico."
                )
            if not folder and (not src.is_file() or src.suffix.lower() != ".md"):
                raise ValueError("Nota inexistente.")
            if dest:
                target = checked(root, dest, not folder)
                if (
                    not target.parent.is_dir()
                    or target.is_relative_to(src)
                    or target.exists()
                ):
                    raise ValueError("Escolha uma pasta existente e um nome livre.")
            else:
                target = (
                    backup_dir(root)
                    / (datetime.now().strftime("%Y%m%d-%H%M%S-%f"))
                    / old
                )
                target.parent.mkdir(parents=True)
            shutil.move(src, target)
            server.undo = (dest or target, old, not dest)
            return {}
        if route in ("/api/export", "/api/import"):
            other = validate_folder(args["path"], server.app_dir)
            if other.is_relative_to(root) or root.is_relative_to(other):
                raise ValueError("Selecione uma pasta independente.")
            if route == "/api/export":
                return {"path": str(snapshot(root, other))}
            files, _, issues = inventory(other)
            if args.get("backup"):
                snapshot(root, backup_dir(root))
            count = 0
            for rel in files:
                target = checked(root, rel)
                if not target.exists():
                    source = checked(other, rel)
                    target.parent.mkdir(parents=True, exist_ok=True)
                    with source.open("rb") as src, target.open("xb") as dst:
                        shutil.copyfileobj(src, dst)
                    count += 1
            return dict(count=count, skipped=len(files) - count + len(issues))
        raise ValueError("Rota inexistente")


def snapshot(root, parent):
    target = parent / ("Cerebro-" + datetime.now().strftime("%Y%m%d-%H%M%S-%f"))
    files, dirs, _ = inventory(root)
    target.mkdir(parents=True)
    for folder in dirs:
        checked(target, folder, False).mkdir(exist_ok=True, parents=True)
    for rel in files:
        shutil.copy2(checked(root, rel), checked(target, rel))
    return target


def inventory_issues(root):
    return inventory(root)[2]
