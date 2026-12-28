"""Índice em memória. Apenas as ligações resolvidas são persistidas."""

from __future__ import annotations

import hashlib
import json
import os
import posixpath
import re
import sqlite3
import unicodedata
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import unquote

import yaml
from markdown_it import MarkdownIt


def fold(text):
    return "".join(
        c
        for c in unicodedata.normalize("NFD", text.casefold())
        if not unicodedata.combining(c)
    )


def wiki(state, silent):
    match = re.compile(r"\[\[([^\]\n|]+)(?:\|([^\]\n]*))?\]\]").match(
        state.src, state.pos
    )
    if not match or state.linkLevel:
        return False
    if not silent:
        token = state.push("link_open", "a", 1)
        token.attrSet("href", match[1].strip())
        token.meta["wiki"] = True
        state.push("text", "", 0).content = match[2] or match[1]
        state.push("link_close", "a", -1)
    state.pos = match.end()
    return True


md = MarkdownIt("commonmark", {"html": False}).enable(["table", "strikethrough"])
md.inline.ruler.before("link", "wiki", wiki)
front = re.compile(r"\A---[ \t]*\n(.*?)^---[ \t]*(?:\n|\Z)", re.S | re.M)


def properties(text):
    match = front.match(text)
    if not match:
        return {}, text, 0, ""
    try:
        data = yaml.safe_load(match[1]) or {}
        if not isinstance(data, dict):
            raise ValueError()
        # Somente valores simples são usados como filtros. O texto original fica intacto.
        fields = {}
        for key, value in data.items():
            if isinstance(value, list):
                value = [str(i) for i in value if not isinstance(i, (dict, list))]
            elif isinstance(value, (dict, set)):
                continue
            else:
                value = str(value) if value is not None else ""
            fields[str(key)] = value
        return fields, text[match.end() :], match[0].count("\n"), ""
    except (yaml.YAMLError, ValueError, RecursionError):
        return {}, text, 0, "YAML inválido"


def values(field):
    return field if isinstance(field, list) else re.split(r"[,\n]", field or "")


def parse(path, text, render=False):
    props, body, offset, error = properties(text)
    tags = {s.strip().lstrip("#") for s in values(props.get("tags"))}
    aliases = [s.strip() for s in values(props.get("aliases")) if s.strip()]
    links, headings, tasks = [], [], []
    env = {}
    tokens = md.parse(body, env)
    lines = body.splitlines()
    for i, block in enumerate(tokens):
        if block.type != "inline":
            continue
        start = block.map[0] if block.map else 0
        number = start + offset + 1
        if i and tokens[i - 1].type == "heading_open":
            headings.append(
                dict(line=number, title=block.content, depth=int(tokens[i - 1].tag[1]))
            )
        task = re.match(r"^\[([ xX])\]\s+(.+)", block.content)
        if (
            task
            and start < len(lines)
            and re.match(r"^\s*(?:[-+*]|\d+[.)])\s+\[[ xX]\]", lines[start])
        ):
            tasks.append(dict(line=number, done=task[1].lower() == "x", title=task[2]))
        for token in block.children or []:
            if token.type in ("softbreak", "hardbreak"):
                number += 1
            if token.type == "text":
                tags.update(re.findall(r"(?<!\w)#([\w/-]+)", token.content))
            if token.type == "image":
                token.type, token.tag, token.attrs = "text", "", {}
                token.content = "[Imagem · " + token.content + "]"
            if token.type != "link_open":
                continue
            raw = token.attrGet("href") or ""
            token.attrs = {}
            href = unquote(raw.split("#")[0]).replace("\\", "/").strip()
            is_wiki = token.meta.get("wiki", False)
            if re.match(r"^[a-z][\w+.-]*:|^//", href, re.I) or not href:
                continue
            if not is_wiki and not href.lower().endswith(".md"):
                continue
            if is_wiki and not href.lower().endswith(".md"):
                href += ".md"
            base = (
                ""
                if href.startswith("/")
                or is_wiki
                and not href.startswith(("./", "../"))
                else posixpath.dirname(path)
            )
            dest = posixpath.normpath(posixpath.join(base, href.lstrip("/")))
            token.attrSet("data-ref", str(len(links)))
            links.append(
                dict(
                    ref=dest,
                    wiki=is_wiki and "/" not in href,
                    line=number,
                    snippet=block.content[:180],
                )
            )
    if render:
        return md.renderer.render(tokens, md.options, env)
    return dict(
        path=path,
        title=Path(path).stem,
        props=props,
        aliases=aliases,
        tags=sorted(tags - {""}),
        error=error,
        headings=headings,
        tasks=tasks,
        refs=links,
    )


def inventory(root, created=None):
    files, dirs, issues = {}, {}, []

    def visit(folder):
        with os.scandir(folder) as entries:
            for item in entries:
                p = Path(item.path)
                rel = p.relative_to(root).as_posix()
                try:
                    stat = item.stat(follow_symlinks=False)
                    if (
                        item.is_symlink()
                        or getattr(stat, "st_file_attributes", 0) & 1024
                    ):
                        issues.append(rel + " (atalho ou ponto de montagem)")
                    elif item.name.startswith("."):
                        issues.append(rel + " (oculto)")
                    elif item.is_dir(follow_symlinks=False):
                        dirs[rel] = stat.st_mtime
                        if created is not None:
                            created[rel] = getattr(stat, "st_birthtime", stat.st_ctime if os.name == "nt" else None)
                        visit(p)
                    elif p.suffix.lower() == ".md" and item.is_file():
                        files[rel] = (stat.st_size, stat.st_mtime_ns)
                        if created is not None:
                            created[rel] = getattr(stat, "st_birthtime", stat.st_ctime if os.name == "nt" else None)
                    else:
                        issues.append(rel)
                except OSError:
                    issues.append(rel + " (indisponível)")

    visit(root)
    return files, dirs, issues


class Library:
    def __init__(self, root):
        self.root = root
        self.stats = {}
        self.docs = {}
        self.texts = {}
        self.db = sqlite3.connect(":memory:", check_same_thread=False)
        try:
            self.db.execute(
                "CREATE VIRTUAL TABLE notes USING fts5(path,body,original UNINDEXED,tokenize='trigram')"
            )
        except sqlite3.Error:
            self.db.close()
            self.db = None
        self.signature = None

    def scan(self):
        self.created = {}
        files, self.dirs, self.issues = inventory(self.root, self.created)
        changed = self.signature is None or files != self.stats
        if changed:
            for name in self.stats.keys() - files.keys():
                self.remove(name)
            for name, stamp in tuple(files.items()):
                if stamp == self.stats.get(name):
                    continue
                self.remove(name)
                try:
                    text = (self.root / name).read_text(encoding="utf-8-sig")
                    doc = parse(name, text)
                except (OSError, UnicodeError, RecursionError):
                    self.issues.append(name + " (leitura ou formato inválido)")
                    del files[name]
                    continue
                self.docs[name] = dict(doc, mtime=stamp[1] / 1e9)
                self.texts[name] = text
                if self.db:
                    self.db.execute(
                        "INSERT INTO notes VALUES (?, ?, ?)",
                        (fold(name), fold(text), name),
                    )
            if self.db:
                self.db.commit()
            self.stats = files
            self.signature = hashlib.sha256(
                json.dumps(files, sort_keys=True).encode()
            ).hexdigest()
            self.connect()
        return changed

    def remove(self, path):
        if self.db and path in self.docs:
            self.db.execute("DELETE FROM notes WHERE original=?", (path,))
        self.docs.pop(path, None)
        self.texts.pop(path, None)

    def connect(self):
        exact = {name.casefold(): name for name in self.docs}
        lookup = defaultdict(set)
        for path, doc in self.docs.items():
            for key in [doc["title"], *doc["aliases"]]:
                lookup[key.casefold()].add(path)
        self.ambiguous = sorted(k for k, v in lookup.items() if len(v) > 1)
        edges = set()
        for path, doc in self.docs.items():
            for link in doc["refs"]:
                ref = link["ref"].casefold()
                target = exact.get(ref)
                choices = lookup.get(ref[:-3], set()) if link["wiki"] else set()
                if not target and len(choices) == 1:
                    target = next(iter(choices))
                link.update(target=target, ambiguous=not target and len(choices) > 1)
                if target and target != path:
                    edges.add((path, target))
        self.graph = dict(
            signature=self.signature,
            nodes=sorted({x for edge in edges for x in edge}),
            edges=[dict(source=a, target=b) for a, b in sorted(edges)],
            updated_at=datetime.now(timezone.utc).isoformat(),
        )

    def search(self, query, sort):
        terms, filters = [], []
        for part in re.findall(r'(?:[^\s"]+|"[^"]*")+', query):
            key, sep, value = part.replace('"', "").partition(":")
            if sep and key in ("tag", "pasta", "nome", "prop"):
                filters.append((key, fold(value)))
            else:
                terms.append(fold(part.strip('"')))
        matches = []
        rank = {}
        if self.db and any(len(t) >= 3 for t in terms):
            expr = " AND ".join(
                '"' + t.replace('"', '""') + '"' for t in terms if len(t) >= 3
            )
            rank = dict(
                self.db.execute(
                    "SELECT original,bm25(notes,6,1) FROM notes WHERE notes MATCH ?",
                    (expr,),
                )
            )
            if not rank:
                return []
        for path, doc in self.docs.items():
            name = fold(path)
            if rank and path not in rank:
                continue
            fields = {
                "tag": [fold(t) for t in doc["tags"]],
                "nome": fold(doc["title"]),
                "pasta": fold(posixpath.dirname(path)),
                "prop": fold("\n".join(f"{k}={v}" for k, v in doc["props"].items())),
            }
            if any(v.lstrip("#") not in fields[k] for k, v in filters):
                continue
            text = self.texts[path]
            if terms and not all(
                t in name or (rank and len(t) >= 3) or t in fold(text) for t in terms
            ):
                continue
            line, snippet = 1, text[:220]
            for i, s in enumerate(text.splitlines(), 1):
                hits = [fold(s).find(t) for t in terms if t in fold(s)]
                if hits:
                    start = max(0, min(hits) - 60)
                    line, snippet = i, s[start : start + 220]
                    break
            priority = rank.get(path, 0) - sum(
                10 for t in terms if t in fold(doc["title"])
            )
            matches.append(
                dict(
                    path=path,
                    line=line,
                    snippet=snippet,
                    rank=priority,
                    mtime=doc["mtime"],
                )
            )
        return sorted(
            matches,
            key=lambda row: (
                {"nome": fold(row["path"]), "data": -row["mtime"]}.get(
                    sort, row["rank"]
                ),
                row["path"],
            ),
        )
