#!/usr/bin/env python3
"""저장소에 인증키가 들어갔는지, 외부 스크립트의 버전과 내용이 고정됐는지 확인한다.

GitHub의 키 차단은 공공데이터포털 같은 국내 키를 알아보지 못하므로 따로 검사한다.
찾은 값은 로그에 남지 않도록 파일과 줄 번호만 출력한다."""
import re
import subprocess
import sys

KEYS = re.compile(
    r"AIza[0-9A-Za-z_\-]{35}|\bsk-[A-Za-z0-9_\-]{20,}|\bgh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}"
    r"|\bAKIA[0-9A-Z]{16}\b|\bsb_secret_[A-Za-z0-9_\-]{10,}|\beyJ[\w\-]{10,}\.eyJ[\w\-]{10,}\.[\w\-]{10,}"
    r"|-----BEGIN [A-Z ]*PRIVATE KEY-----"
    r"|(?i:service_?key|app_?key|api_?key|client_?secret|secret_?key|password|token)[\"']?\s*[:=]\s*[\"'][A-Za-z0-9%+/=_\-]{24,}[\"']"
    r"|(?i:[?&](?:service_?key|app_?key|key)=)[A-Za-z0-9%+/=_\-]{24,}"
)
SCRIPT = re.compile(r"<script\b[^>]*\bsrc=[\"']https://[^>]*>", re.I)
PINNED = re.compile(r"[@/]\d+\.\d+\.\d+/")


def problems(path, text):
    for number, line in enumerate(text.splitlines(), 1):
        if KEYS.search(line):
            yield f"{path}:{number}: 인증키로 보이는 값이 있습니다. 커밋했다면 키를 새로 발급해야 합니다."
        if path.endswith(".html"):
            for tag in SCRIPT.findall(line):
                if "integrity=" not in tag or not PINNED.search(tag):
                    yield f"{path}:{number}: 외부 스크립트에 고정 버전과 integrity가 필요합니다."


def main():
    names = subprocess.run(["git", "ls-files", "-z"], check=True, capture_output=True).stdout.decode().split("\0")
    found = []
    for path in filter(None, names):
        try:
            with open(path, encoding="utf-8") as file:
                found += problems(path, file.read())
        except (UnicodeDecodeError, FileNotFoundError, IsADirectoryError):
            continue
    print("\n".join(found) or f"ok: 파일 {len(names) - 1}개에서 인증키와 고정되지 않은 외부 스크립트가 없습니다.")
    return bool(found)


if __name__ == "__main__":
    # 검사 자체가 동작하는지 먼저 확인한다.
    assert list(problems("a.js", 'serviceKey: "' + "a1" * 20 + '"'))
    assert list(problems("a.py", "https://example.test/?serviceKey=" + "a1" * 20))
    assert list(problems("a.html", '<script src="https://cdn.example/lib@2"></script>'))
    assert not list(problems("a.js", "const key = process.env.MOLIT_SERVICE_KEY;"))
    sys.exit(main())
