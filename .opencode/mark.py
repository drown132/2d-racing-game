import re, io
p = r"specs\001-top-down-racing-game\tasks.md"
s = io.open(p, encoding="utf-8").read()
def mark(m):
    n = int(m.group(2))
    if n <= 32:
        return f"- [X] T{n:03d}"
    return m.group(0)
s2 = re.sub(r"- \[ \] T(\d{3})", lambda m: (f"- [X] T{m.group(1)}" if int(m.group(1)) <= 32 else m.group(0)), s)
io.open(p, "w", encoding="utf-8", newline="").write(s2)
print("marked", len(re.findall(r"- \[X\] T\d{3}", s2)))
print("remaining", len(re.findall(r"- \[ \] T\d{3}", s2)))
