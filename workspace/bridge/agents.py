"""Report known CLI executables beneath the specified PowerShell PIDs only."""
import ctypes as c
from ctypes import wintypes as w
import json
import sys

KNOWN = {"codex.exe": "Codex", "claude.exe": "Claude", "agy.exe": "Antigravity",
         "gemini.exe": "Gemini", "grok.exe": "Grok", "qwen.exe": "Qwen"}


class Process(c.Structure):
    _fields_ = [("size", w.DWORD), ("usage", w.DWORD), ("pid", w.DWORD),
                ("heap", c.c_size_t), ("module", w.DWORD), ("threads", w.DWORD),
                ("parent", w.DWORD), ("priority", w.LONG), ("flags", w.DWORD),
                ("exe", w.WCHAR * 260)]


def snapshot():
    kernel = c.WinDLL("kernel32", use_last_error=True)
    create = kernel.CreateToolhelp32Snapshot
    create.restype = w.HANDLE
    handle = create(2, 0)
    if handle == w.HANDLE(-1).value:
        raise c.WinError()
    try:
        entry = Process()
        entry.size = c.sizeof(entry)
        scan = kernel.Process32FirstW
        while scan(w.HANDLE(handle), c.byref(entry)):
            yield entry.pid, entry.parent, entry.exe.lower()
            scan = kernel.Process32NextW
    finally:
        kernel.CloseHandle(w.HANDLE(handle))


def identify(roots, rows):
    parents = {pid: parent for pid, parent, _ in rows}
    names = {}
    for pid, parent, exe in rows:
        if exe not in KNOWN:
            continue
        seen = {pid}
        while parent in parents and parent not in seen:
            if parent in roots:
                names[parent] = KNOWN[exe]
                break
            seen.add(parent)
            parent = parents[parent]
    return names


if __name__ == "__main__":
    roots = set(map(int, sys.argv[1:]))
    rows = list(snapshot())
    names = identify(roots, rows)
    # A nested tool may belong to another agent. Only type into direct CLIs.
    result = {root: {"name": name} for root, name in names.items()}
    for root in names:
        direct = [(pid, KNOWN[exe]) for pid, parent, exe in rows
                  if parent == root and exe in KNOWN]
        if len(direct) == 1:
            pid, name = direct[0]
            result[root] = {"name": name, "pid": pid}
    print(json.dumps(result))
