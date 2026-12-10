import json
import sys
from pathlib import Path

from .app import get_data


if __name__ == "__main__":
    output = Path(sys.argv[1])
    output.write_text(json.dumps(get_data(), ensure_ascii=False, allow_nan=False), encoding="utf-8")
