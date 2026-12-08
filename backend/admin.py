"""Local account provisioning and consistent SQLite snapshots."""
import argparse
import getpass
import re
import sqlite3
from pathlib import Path

from . import store


def main():
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="action", required=True)
    create = commands.add_parser("create-user")
    create.add_argument("email")
    create.add_argument("--role", choices=["researcher", "admin"], default="researcher")
    backup = commands.add_parser("backup")
    backup.add_argument("destination", type=Path)
    args = parser.parse_args()
    store.init()
    if args.action == "create-user":
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", args.email):
            parser.error("enter a valid email")
        password = getpass.getpass("Password: ")
        if not 12 <= len(password) <= 128:
            parser.error("password length must be 12–128 characters")
        with store.db(True) as conn:
            conn.execute("INSERT INTO users(email,password,role,created) VALUES(?,?,?,?)",
                         (args.email.lower(), store.digest(password), args.role, store.now()))
    else:
        if args.destination.exists():
            parser.error("backup destination already exists")
        import os
        fd = os.open(args.destination, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        os.close(fd)
        try:
            with store.db() as source, sqlite3.connect(args.destination) as target:
                source.backup(target)
        except BaseException:
            args.destination.unlink(missing_ok=True)
            raise
        print(f"Database snapshot created at {args.destination}")


if __name__ == "__main__":
    main()
