r"""Generate APP_PASSWORD_HASH for the login gate.

Usage (from backend/):
    .venv\Scripts\python.exe tools\make_password.py                # interactive, updates .env
    .venv\Scripts\python.exe tools\make_password.py MiClave123     # one-shot, updates .env
    .venv\Scripts\python.exe tools\make_password.py MiClave123 --no-env   # print only

Prints the env var line for Railway Variables and rewrites APP_PASSWORD_HASH
in the local .env (unless --no-env). The password itself is never stored;
only the PBKDF2 hash travels. Restart the backend after changing .env.
"""
import getpass
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))  # backend/
from app.auth import hash_password  # noqa: E402

ENV_PATH = Path(__file__).resolve().parent.parent / ".env"


def update_env(line: str) -> bool:
    """Replace or append APP_PASSWORD_HASH in .env. Returns True on success."""
    if not ENV_PATH.exists():
        return False
    text = ENV_PATH.read_text(encoding="utf-8")
    if re.search(r"(?m)^APP_PASSWORD_HASH=", text):
        text = re.sub(r"(?m)^APP_PASSWORD_HASH=.*$", line, text)
    else:
        if not text.endswith("\n"):
            text += "\n"
        text += line + "\n"
    ENV_PATH.write_text(text, encoding="utf-8")
    return True


def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    write_env = "--no-env" not in sys.argv

    if args:
        pw = args[0]
    else:
        pw = getpass.getpass("Password para el login: ")
        if getpass.getpass("Repite: ") != pw:
            print("No coinciden.")
            sys.exit(1)
    if len(pw) < 8:
        print("Usa al menos 8 caracteres.")
        sys.exit(1)

    line = f"APP_PASSWORD_HASH={hash_password(pw)}"

    if write_env and update_env(line):
        print(f".env actualizado: {ENV_PATH}")
        print("Reinicia el backend para aplicar el cambio.\n")
    elif write_env:
        print(f"No se encontró {ENV_PATH} — solo se imprime la línea.\n")

    print("=== Railway Variables ===")
    print(line)


if __name__ == "__main__":
    main()
