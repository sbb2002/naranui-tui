"""NARANUI transport profile for the local sketchbook A2A/1.1 codec."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from codec import Keyword as K, Symbol as S, decode, encode, validate_frame


def pack(src, dst, seq, body):
    if body.lstrip().startswith("(a2a/"):
        frame = decode(body)
    else:
        frame = [S("a2a/1.1"), K("from"), S(src), K("to"), [S(dst)],
                 K("seq"), seq, K("intent"), S("MSG"), K("payload"), [S("!"), body]]
    fields = validate_frame(frame)
    if fields["from"] != S(src) or fields["to"] not in (S(dst), [S(dst)]):
        raise ValueError("frame sender or recipient mismatch")
    if not seq <= fields["seq"] < 2**53 - 1:
        raise ValueError(f"expected seq >= {seq}")
    payload = fields["payload"]
    if isinstance(payload, list) and len(payload) == 2 and isinstance(payload[0], S):
        payload = payload[1]
    display = payload if isinstance(payload, str) else encode(payload)
    return dict(wire=encode(frame), seq=fields["seq"], display=display)


if __name__ == "__main__":
    try:
        print(json.dumps(pack(**json.load(sys.stdin))))
    except (ValueError, RecursionError, OverflowError) as exc:
        print(json.dumps({"error": str(exc)[:180]}))
