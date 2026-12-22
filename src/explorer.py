"""Read-only, curated feature maps with source anchors. Target code is never imported."""
import ast
from hashlib import sha256
from pathlib import Path


def find_span(source, anchor):
    if anchor.startswith("~"):
        matches = [(i, i) for i, line in enumerate(source.splitlines(), 1)
                   if anchor[1:] in line]
    else:
        scope = [ast.parse(source)]
        for name in anchor.split("."):
            scope = [node for parent in scope for node in parent.body
                     if isinstance(node, (ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef))
                     and node.name == name]
        matches = [(node.lineno, node.end_lineno) for node in scope]
    if len(matches) != 1:
        raise ValueError("중복 위치" if matches else "위치 미확인")
    return matches[0]


def inspect_map(root, spec):
    root = Path(root).resolve(strict=True)
    if not root.is_dir():
        raise ValueError("프로젝트 폴더가 필요합니다.")
    nodes, files = {}, {}
    for key, (name, filename, anchor, note) in spec["nodes"].items():
        path = (root / filename).resolve()
        if not path.is_relative_to(root) or path.suffix not in (".py", ".js", ".cjs"):
            raise ValueError("허용되지 않는 소스 경로: "+filename)
        item = nodes[key] = dict(id=key, name=name, file=filename, anchor=anchor,
                                 note=note, kind="문자열" if anchor.startswith("~") else "AST")
        try:
            if path not in files:
                if not path.is_file() or path.stat().st_size > 2_000_000:
                    raise ValueError("파일 없음 또는 크기 제한 초과")
                files[path] = path.read_text(encoding="utf-8-sig")
            source = files[path]
            start, end = find_span(source, anchor)
            if anchor.startswith("~"):
                start, end = max(1,start-2), min(len(source.splitlines()),end+3)
            snippet = "\n".join(source.splitlines()[start-1:end])
            item.update(start=start, end=end, code=snippet, digest=sha256(snippet.encode()).hexdigest())
        except (SyntaxError, UnicodeError):
            item["error"] = "구문 또는 인코딩 오류"
        except OSError:
            item["error"] = "읽기 실패"
        except ValueError as exc:
            item["error"] = str(exc)
    for feature in spec["features"]:
        for route in feature["paths"]:
            for key in route["steps"]:
                if key not in nodes:
                    raise ValueError("알 수 없는 블록: "+key)
    return {**spec,"nodes":nodes}
