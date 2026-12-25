"""Report known CLI executables beneath the specified PowerShell PIDs only."""
import ctypes as c
from ctypes import wintypes as w
import json
import re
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


def command(pid):
    """The command line of a process, empty if Windows does not tell."""
    kernel, nt = c.WinDLL("kernel32"), c.WinDLL("ntdll")
    kernel.OpenProcess.restype = w.HANDLE
    handle = w.HANDLE(kernel.OpenProcess(0x1000, False, pid))  # PROCESS_QUERY_LIMITED_INFORMATION
    if not handle:
        return ""
    try:
        size = w.ULONG()
        nt.NtQueryInformationProcess(handle, 60, None, 0, c.byref(size))  # ProcessCommandLineInformation
        data = c.create_string_buffer(max(size.value, 16))
        if nt.NtQueryInformationProcess(handle, 60, data, len(data), c.byref(size)):
            return ""
        # A UNICODE_STRING: length in bytes, then the address of the text in this same buffer.
        return c.wstring_at(c.c_void_p.from_buffer(data, 8).value, c.c_ushort.from_buffer(data).value // 2)
    finally:
        kernel.CloseHandle(handle)


def resumes(name, line):
    """Whether this command goes on with an old conversation. What else it says stays here."""
    options = re.sub(r'"[^"]*"', '""', line)  # not the words of a quoted request
    if name == "Codex":  # its -c sets an option
        return bool(re.search(r"\sresume(?=\s|$)", options))
    return bool(re.search(r"\s(-[cr]|--continue|--resume|--conversation|--from-pr)(?=[\s=]|$)", options))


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
            result[root] = {"name": name, "pid": pid, "resumed": resumes(name, command(pid))}
    print(json.dumps(result))
