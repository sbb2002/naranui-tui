"""Zero-dependency, fail-closed, lossless A2A/1.1 S-expression codec."""

from __future__ import annotations

from dataclasses import dataclass
import math
import re
from typing import Any


class CodecError(ValueError):
    """Raised when lexical, syntactic, or semantic codec invariants fail."""


_KW_RE = re.compile(r"^[A-Za-z0-9_./+!?-]+$")
_SYM_RE = re.compile(r"^[A-Za-z_./+!?-][A-Za-z0-9_./+!?:-]*$")
_INT_RE = re.compile(r"^-?[0-9]+$")
_FLOAT_RE = re.compile(r"^-?[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$")
_RESERVED_SYMS = frozenset({"nil", "true", "false", "NaN", "Inf", "-Inf", "+Inf", "nan", "inf", "-inf", "+inf"})
_NONFINITE_LITERALS = frozenset({"nan", "inf", "-inf", "+inf"})
_WHITESPACE = frozenset({" ", "\t", "\n", "\r"})
_DELIMS = frozenset({"(", ")", "{", "}"})

_ESCAPE_MAP = {
    "\\": "\\",
    "'": "'",
    '"': '"',
    "n": "\n",
    "t": "\t",
    "r": "\r",
}


@dataclass(frozen=True, order=True)
class Keyword:
    """Keyword atom (`:<ident>`)."""

    name: str

    def __post_init__(self) -> None:
        if not isinstance(self.name, str) or not _KW_RE.match(self.name):
            raise CodecError(f"Invalid keyword name: {self.name!r}")

    def __repr__(self) -> str:
        return f"Keyword({self.name!r})"


@dataclass(frozen=True, order=True)
class Symbol:
    """Symbol atom (`<sym-start><sym-rest>*`, excluding nil/true/false)."""

    name: str

    def __post_init__(self) -> None:
        if (
            not isinstance(self.name, str)
            or self.name in _RESERVED_SYMS
            or not _SYM_RE.match(self.name)
        ):
            raise CodecError(f"Invalid symbol name: {self.name!r}")

    def __repr__(self) -> str:
        return f"Symbol({self.name!r})"


def _encode_str(val: str) -> str:
    out: list[str] = ["'"]
    for ch in val:
        if ch == "\\":
            out.append("\\\\")
        elif ch == "'":
            out.append("\\'")
        elif ch == "\n":
            out.append("\\n")
        elif ch == "\t":
            out.append("\\t")
        elif ch == "\r":
            out.append("\\r")
        else:
            out.append(ch)
    out.append("'")
    return "".join(out)


def encode(ast: Any) -> str:
    """Canonically encode a Python AST value into A2A/1.1 wire format."""
    if ast is None:
        return "nil"
    if isinstance(ast, bool):
        return "true" if ast else "false"
    if isinstance(ast, int):
        return str(ast)
    if isinstance(ast, float):
        if not math.isfinite(ast):
            raise CodecError(f"Non-finite float is forbidden: {ast!r}")
        return repr(ast)
    if isinstance(ast, str):
        return _encode_str(ast)
    if isinstance(ast, Keyword):
        if not _KW_RE.match(ast.name):
            raise CodecError(f"Invalid keyword name: {ast.name!r}")
        return f":{ast.name}"
    if isinstance(ast, Symbol):
        if ast.name in _RESERVED_SYMS or not _SYM_RE.match(ast.name):
            raise CodecError(f"Invalid symbol name: {ast.name!r}")
        return ast.name
    if isinstance(ast, list):
        return "(" + " ".join(encode(item) for item in ast) + ")"
    if isinstance(ast, dict):
        items: list[tuple[Keyword, Any]] = []
        for k, v in ast.items():
            if not isinstance(k, Keyword):
                raise CodecError(f"kv_map keys must be Keyword, got {type(k).__name__}")
            items.append((k, v))
        items.sort(key=lambda kv: kv[0].name)
        parts: list[str] = []
        for k, v in items:
            parts.append(encode(k))
            parts.append(encode(v))
        return "{" + " ".join(parts) + "}"
    raise CodecError(f"Unsupported AST type: {type(ast).__name__}")


class _Parser:
    def __init__(self, text: str) -> None:
        if not isinstance(text, str):
            raise CodecError(f"Input must be str, got {type(text).__name__}")
        self.text = text
        self.n = len(text)
        self.pos = 0

    def _skip_ws_and_comments(self) -> None:
        text = self.text
        n = self.n
        while self.pos < n:
            ch = text[self.pos]
            if ch in _WHITESPACE:
                self.pos += 1
            elif ch == ";":
                self.pos += 1
                while self.pos < n and text[self.pos] != "\n":
                    self.pos += 1
            else:
                break

    def parse_one(self) -> Any:
        self._skip_ws_and_comments()
        if self.pos >= self.n:
            raise CodecError("Empty input: expected an S-expression")
        val = self._parse_form()
        self._skip_ws_and_comments()
        if self.pos < self.n:
            raise CodecError(
                f"Trailing tokens at offset {self.pos}: {self.text[self.pos:self.pos + 20]!r}"
            )
        return val

    def _parse_form(self) -> Any:
        if self.pos >= self.n:
            raise CodecError("Unexpected EOF")
        ch = self.text[self.pos]
        if ch == "(":
            return self._parse_list()
        if ch == "{":
            return self._parse_map()
        if ch == ")" or ch == "}":
            raise CodecError(f"Unexpected closing delimiter {ch!r} at offset {self.pos}")
        if ch == "'" or ch == '"':
            return self._parse_str(ch)
        return self._parse_atom()

    def _parse_list(self) -> list[Any]:
        start = self.pos
        self.pos += 1  # consume '('
        items: list[Any] = []
        while True:
            self._skip_ws_and_comments()
            if self.pos >= self.n:
                raise CodecError(f"Unclosed '(' starting at offset {start}")
            ch = self.text[self.pos]
            if ch == ")":
                self.pos += 1
                return items
            if ch == "}":
                raise CodecError(f"Mismatched '}}' inside '(' at offset {self.pos}")
            items.append(self._parse_form())

    def _parse_map(self) -> dict[Keyword, Any]:
        start = self.pos
        self.pos += 1  # consume '{'
        result: dict[Keyword, Any] = {}
        while True:
            self._skip_ws_and_comments()
            if self.pos >= self.n:
                raise CodecError(f"Unclosed '{{' starting at offset {start}")
            ch = self.text[self.pos]
            if ch == "}":
                self.pos += 1
                return result
            if ch == ")":
                raise CodecError(f"Mismatched ')' inside '{{' at offset {self.pos}")
            key_pos = self.pos
            key = self._parse_form()
            if not isinstance(key, Keyword):
                raise CodecError(
                    f"kv_map key at offset {key_pos} must be Keyword, got {type(key).__name__}"
                )
            if key in result:
                raise CodecError(f"Duplicate kv_map key {encode(key)} at offset {key_pos}")
            self._skip_ws_and_comments()
            if self.pos >= self.n or self.text[self.pos] == "}":
                raise CodecError(
                    f"Odd number of elements in kv_map for key {encode(key)} at offset {key_pos}"
                )
            val = self._parse_form()
            result[key] = val

    def _parse_str(self, quote: str) -> str:
        start = self.pos
        self.pos += 1  # consume opening quote
        out: list[str] = []
        while self.pos < self.n:
            ch = self.text[self.pos]
            if ch == quote:
                self.pos += 1
                return "".join(out)
            if ch == "\\":
                self.pos += 1
                if self.pos >= self.n:
                    raise CodecError(f"Unclosed escape at EOF in string from offset {start}")
                esc = self.text[self.pos]
                mapped = _ESCAPE_MAP.get(esc)
                if mapped is None:
                    raise CodecError(
                        f"Invalid escape '\\{esc}' at offset {self.pos - 1}"
                    )
                out.append(mapped)
                self.pos += 1
            else:
                out.append(ch)
                self.pos += 1
        raise CodecError(f"Unclosed string starting at offset {start}")

    def _parse_atom(self) -> Any:
        start = self.pos
        while self.pos < self.n:
            ch = self.text[self.pos]
            if ch in _WHITESPACE or ch in _DELIMS or ch in {";", "'", '"'}:
                break
            self.pos += 1
        tok = self.text[start:self.pos]
        if not tok:
            raise CodecError(f"Unexpected character {self.text[self.pos]!r} at offset {self.pos}")

        if tok == "nil":
            return None
        if tok == "true":
            return True
        if tok == "false":
            return False

        if tok.startswith(":"):
            ident = tok[1:]
            if not _KW_RE.match(ident):
                raise CodecError(f"Invalid keyword {tok!r} at offset {start}")
            return Keyword(ident)

        if _INT_RE.match(tok):
            return int(tok)

        if _FLOAT_RE.match(tok) and ("." in tok or "e" in tok or "E" in tok):
            val = float(tok)
            if not math.isfinite(val):
                raise CodecError(f"Non-finite float {tok!r} at offset {start}")
            return val

        if tok.lower() in _NONFINITE_LITERALS:
            raise CodecError(f"Non-finite float literal {tok!r} at offset {start}")

        if _SYM_RE.match(tok):
            return Symbol(tok)

        raise CodecError(f"Invalid atom {tok!r} at offset {start}")


def decode(text: str) -> Any:
    """Decode A2A/1.1 wire text into a Python AST value (fail-closed)."""
    return _Parser(text).parse_one()


def canon(text: str) -> str:
    """Decode and canonically re-encode A2A/1.1 wire text."""
    return encode(decode(text))


def validate(ast: Any) -> dict[str, Any]:
    """Validate an A2A/1.1 frame envelope AST; returns field dict or raises CodecError."""
    return validate_frame(ast)


def _is_sym_or_sym_list(val: Any) -> bool:
    if isinstance(val, Symbol):
        return True
    if isinstance(val, list) and len(val) > 0:
        return all(isinstance(x, Symbol) for x in val)
    return False


def validate_frame(ast: Any) -> dict[str, Any]:
    """Validate an A2A/1.1 frame envelope and return its parsed field dict."""
    if not isinstance(ast, list) or len(ast) < 1:
        raise CodecError("Frame must be a non-empty list")
    if ast[0] != Symbol("a2a/1.1"):
        raise CodecError(f"Frame head must be Symbol('a2a/1.1'), got {ast[0]!r}")
    if (len(ast) - 1) % 2 != 0:
        raise CodecError("Frame key-value pairs must have even length")

    fields: dict[str, Any] = {}
    for i in range(1, len(ast), 2):
        k = ast[i]
        v = ast[i + 1]
        if not isinstance(k, Keyword):
            raise CodecError(f"Frame field key must be Keyword, got {k!r}")
        if k.name in fields:
            raise CodecError(f"Duplicate frame field :{k.name}")
        fields[k.name] = v

    allowed = {"from", "to", "seq", "ref", "intent", "delta", "payload"}
    unknown = set(fields.keys()) - allowed
    if unknown:
        raise CodecError(f"Unknown frame fields: {sorted(unknown)}")

    required = {"from", "to", "seq", "intent", "payload"}
    missing = required - set(fields.keys())
    if missing:
        raise CodecError(f"Missing required frame fields: {sorted(missing)}")

    if not isinstance(fields["from"], Symbol):
        raise CodecError("Frame :from must be Symbol")
    if not _is_sym_or_sym_list(fields["to"]):
        raise CodecError("Frame :to must be Symbol or non-empty list[Symbol]")
    if isinstance(fields["seq"], bool) or not isinstance(fields["seq"], int):
        raise CodecError("Frame :seq must be int")
    if "ref" in fields and not _is_sym_or_sym_list(fields["ref"]):
        raise CodecError("Frame :ref must be Symbol or non-empty list[Symbol]")
    if not isinstance(fields["intent"], Symbol):
        raise CodecError("Frame :intent must be Symbol")

    return fields
