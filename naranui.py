"""NARANUI · first read-only terminal inspector."""
import argparse
import json
from pathlib import Path
import sys
from src.explorer import inspect_map

ROOT = Path(__file__).resolve().parent


def overview(data):
    nodes = data["nodes"]
    ok = sum("error" not in n for n in nodes.values())
    print(f'\nNARANUI  /  {data["name"]}    위치 확인 {ok}/{len(nodes)}')
    print("경로는 작성된 설계 가설 · 근거는 현재 소스 · 실행 미관측")
    for feature in data["features"]:
        print(f'\n{feature["id"]}  {feature["name"]}  │  {feature["question"]}')
        for route in feature["paths"]:
            path = [nodes[k]["name"]+(" ⚠" if "error" in nodes[k] else "") for k in route["steps"]]
            print("  "+route["label"]+"   "+" → ".join(path))


def detail(data, key, show_code=False):
    node = data["nodes"][key]
    print(f'\n{node["name"]} · {node["note"]}')
    print(f'{node["file"]}  {node["anchor"].lstrip("~")}  [{node["kind"]}]')
    print("관련 기능  "+" / ".join(f["name"] for f in data["features"]
                                  if any(key in p["steps"] for p in f["paths"])))
    if "error" in node:
        print("확인 필요 · "+node["error"])
    else:
        print(f'위치  L{node["start"]}–{node["end"]}')
        if show_code:
            for i,line in enumerate(node["code"].splitlines(),node["start"]):
                print(f'{i:4} │ '+"".join(ch if ch.isprintable() else repr(ch)[1:-1] for ch in line.expandtabs(4)))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", nargs="?", type=Path, default=ROOT.parent/"gpchan-records")
    parser.add_argument("--map", type=Path, default=ROOT/"examples/gpchan.json")
    parser.add_argument("--node")
    parser.add_argument("--code", action="store_true")
    parser.add_argument("--json", action="store_true")
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    def scan():
        return inspect_map(args.root, json.loads(args.map.read_text(encoding="utf-8-sig")))
    data = scan()
    nodes = data["nodes"]
    if args.node and args.node not in nodes:
        parser.error("unknown node: "+args.node)
    if args.json:
        obj = nodes[args.node] if args.node else data
        if not args.code:
            for n in nodes.values():
                n.pop("code",None)
        print(json.dumps(obj,ensure_ascii=False,indent=2))
    elif args.node:
        detail(data,args.node,args.code)
    else:
        overview(data)
    if args.check:
        return int(any("error" in n for n in nodes.values()))
    if args.node or args.json or not sys.stdin.isatty():
        return 0

    while True:
        print(f"\n[1–{len(data['features'])}] 기능   [r] 다시 분석   [q] 종료")
        choice = input("나란히 › ").strip()
        if choice=="q":
            break
        if choice=="r":
            latest = scan()
            for key,item in latest["nodes"].items():
                if item!=data["nodes"].get(key):
                    print("변화 감지 · "+item["name"])
            data=latest
            overview(data)
            continue
        if not choice.isdecimal() or not 1<=int(choice)<=len(data["features"]):
            continue
        feature=data["features"][int(choice)-1]
        keys=list(dict.fromkeys(k for p in feature["paths"] for k in p["steps"]))
        print(feature["question"])
        for i,k in enumerate(keys,1):
            print(f'{i:2}  {data["nodes"][k]["name"]}  ({k})')
        while True:
            answer=input("블록 번호 · Enter로 돌아가기 › ").strip()
            if not answer:
                overview(data)
                break
            if answer.isdecimal() and 1<=int(answer)<=len(keys):
                key=keys[int(answer)-1]
                detail(data,key)
                if input("코드 보기 [c] · Enter로 계속 › ").strip()=="c":
                    detail(data,key,True)
    return 0


if __name__=="__main__":
    if hasattr(sys.stdout,"reconfigure"):
        sys.stdout.reconfigure(encoding="utf8")
    try:
        sys.exit(main())
    except (OSError,ValueError,KeyError,TypeError) as exc:
        sys.exit(f"NARANUI · {exc}")
    except (EOFError, KeyboardInterrupt):
        pass
