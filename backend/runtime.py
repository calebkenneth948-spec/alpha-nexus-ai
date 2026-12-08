"""Start the container on its injected port and prepare its SQLite mount."""
import os
from pathlib import Path

import uvicorn


def main():
    data = Path(os.getenv("ALPHA_DATA_DIR", "/var/lib/alpha"))
    data.mkdir(parents=True, exist_ok=True)
    if os.getuid() == 0:
        from pwd import getpwnam

        user = getpwnam("alpha")
        os.chown(data, user.pw_uid, user.pw_gid)
        os.setgroups([])
        os.setgid(user.pw_gid)
        os.setuid(user.pw_uid)
    uvicorn.run("backend.main:app", host="0.0.0.0", port=int(os.getenv("PORT", "3000")), access_log=False)


if __name__ == "__main__":
    main()
