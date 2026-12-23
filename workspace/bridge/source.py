"""Resolve a batch of anchors without importing any project code."""
import json
import sys
from hashlib import sha256
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "src"))
from explorer import find_span


def check(payload):
    result = {}
    for group in payload:
        try:
            source = Path(group["path"]).read_text(encoding="utf-8-sig")
            lines = source.splitlines()
        except (OSError, UnicodeError):
            for node in group["nodes"]:
                result[node["id"]] = {"error": "파일 읽기 또는 인코딩 오류"}
            continue
        for node in group["nodes"]:
            anchor = node["anchor"]
            try:
                if anchor == "@file":
                    start, end = 1, max(1, len(lines))
                else:
                    start, end = find_span(source, anchor)
                    if anchor.startswith("~"):
                        start, end = max(1, start - 2), min(len(lines), end + 3)
                snippet = "\n".join(lines[start - 1:end])
                result[node["id"]] = dict(start=start, end=end, digest=sha256(snippet.encode()).hexdigest())
            except (ValueError, SyntaxError, RecursionError) as exc:
                result[node["id"]] = {"error": str(exc) if isinstance(exc, ValueError) else "소스 구문 확인 필요"}
    return result


if __name__ == "__main__":
    print(json.dumps(check(json.load(sys.stdin)), ensure_ascii=False))
