"""Inicializador do Cérebro. Configuração fica junto a este arquivo/executável."""

from __future__ import annotations

import secrets
import sys
import threading
import webbrowser
from pathlib import Path
from http.server import ThreadingHTTPServer

ROOT = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
APP_DIR = (
    Path(sys.executable).resolve().parent
    if getattr(sys, "frozen", False)
    else Path(__file__).resolve().parent
)
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.server import Handler, load_config  # noqa: E402


class DesktopBridge:
    def __init__(self):
        self._unsaved = False

    def editing(self, pending):
        self._unsaved = bool(pending)

    def select_vault(self):
        try:
            import webview

            result = webview.windows[0].create_file_dialog(
                webview.FileDialog.FOLDER if hasattr(webview, "FileDialog") else webview.FOLDER_DIALOG,
                allow_multiple=False
            )
            return result[0] if result else ""
        except Exception:
            return ""


def main() -> None:
    config_path = APP_DIR / "config.ini"
    try:
        cfg = load_config(config_path)
        if not config_path.is_file():
            raise RuntimeError(
                f"O arquivo de configuração não foi encontrado em {config_path}"
            )
    except Exception as exc:
        message = f"Não foi possível iniciar: o config.ini não está disponível junto ao programa.\n\n{exc}"
        try:
            import tkinter.messagebox as messagebox

            messagebox.showerror("Cérebro — configuração", message)
        except Exception:
            print(message)
        raise SystemExit(1)
    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.daemon_threads = True
    server.app_dir = APP_DIR
    server.resources = ROOT
    server.token = secrets.token_urlsafe(32)
    server.config = cfg
    url = f"http://127.0.0.1:{server.server_port}/"
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        import webview

        bridge = DesktopBridge()
        window = webview.create_window(
            "Cérebro",
            url,
            width=1420,
            height=900,
            min_size=(900, 600),
            js_api=bridge,
        )

        def closing():
            if bridge._unsaved:
                return window.create_confirmation_dialog(
                    "Cérebro", "Há edições sem salvar. Descartar e sair?"
                )

        window.events.closing += closing
        webview.start()
    except ImportError:
        print("pywebview não está instalado; abrindo no navegador.")
        webbrowser.open(url)
        try:
            thread.join()
        except KeyboardInterrupt:
            pass
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    main()
