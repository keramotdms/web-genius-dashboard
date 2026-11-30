"""WCAG contrast checks for the Web Genius light theme token set."""

def lum(hex_color: str) -> float:
    h = hex_color.lstrip("#")
    r, g, b = (int(h[i : i + 2], 16) / 255 for i in (0, 2, 4))
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in (r, g, b)]
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]


def ratio(fg: str, bg: str) -> float:
    l1, l2 = sorted((lum(fg), lum(bg)), reverse=True)
    return (l1 + 0.05) / (l2 + 0.05)


checks = [
    # (fg, bg, min, what)
    ("#1b2537", "#f2f5fa", 4.5, "foreground on background"),
    ("#1b2537", "#ffffff", 4.5, "foreground on card"),
    ("#52617c", "#ffffff", 4.5, "muted-foreground on card"),
    ("#52617c", "#eef1f7", 4.5, "muted-foreground on muted"),
    ("#52617c", "#f2f5fa", 4.5, "muted-foreground on background"),
    ("#221602", "#d97706", 4.5, "primary-foreground on primary (light CTA)"),
    ("#221602", "#fbbf24", 4.5, "primary-foreground on primary (dark CTA, sanity)"),
    ("#d97706", "#ffffff", 3.0, "primary vs card (non-text UI)"),
    ("#d97706", "#f2f5fa", 3.0, "primary vs background (non-text UI)"),
    ("#2a3550", "#e8edf6", 4.5, "secondary-foreground on secondary"),
    ("#24304a", "#e9eef6", 4.5, "accent-foreground on accent"),
    ("#7c90ad", "#ffffff", 3.0, "input edge vs card (non-text)"),
    ("#e11d48", "#ffffff", 3.0, "destructive vs card (non-text)"),
    ("#ffffff", "#e11d48", 4.5, "white on destructive (button)"),
    ("#1b2537", "#f7f9fc", 4.5, "sidebar-foreground on sidebar"),
    # light-mode palette remaps (status text on white card)
    ("#b45309", "#ffffff", 4.5, "amber-700 remap (amber-200/300/400/500 text)"),
    ("#92400e", "#ffffff", 4.5, "amber-800 remap (amber-200 text)"),
    ("#be123c", "#ffffff", 4.5, "rose-700 remap (rose-300/400 text)"),
    ("#047857", "#ffffff", 4.5, "emerald-700 remap (emerald-300/400 text)"),
    ("#0369a1", "#ffffff", 4.5, "sky-700 remap (sky-300/400 text)"),
    ("#0e7490", "#ffffff", 4.5, "cyan-700 remap (cyan-300/400 text)"),
    ("#c2410c", "#ffffff", 4.5, "orange-700 remap (orange-300/400 text)"),
    ("#a16207", "#ffffff", 4.5, "yellow-700 remap (yellow-300 text)"),
    ("#4d7c0f", "#ffffff", 4.5, "lime-700 remap (lime-300/400 text)"),
    ("#15803d", "#ffffff", 4.5, "green-700 remap (green-300 text)"),
    # chart chrome on white card
    ("#52617c", "#ffffff", 4.5, "chart tick on card"),
    ("#1b2537", "#ffffff", 4.5, "chart tickStrong on card"),
    ("#d97706", "#ffffff", 3.0, "chart lead (sales) vs card"),
    ("#64748b", "#ffffff", 3.0, "chart targetLine vs card"),
    ("#7c8fb0", "#ffffff", 2.0, "chart barRest vs card (visible)"),
    ("#c3cfdf", "#ffffff", 1.5, "chart targetBar vs card (subtle context)"),
    # dark sanity (must not regress)
    ("#edf1fa", "#0b1122", 4.5, "DARK foreground on background"),
    ("#9db0d0", "#121b31", 4.5, "DARK muted-foreground on card"),
    ("#221602", "#fbbf24", 4.5, "DARK CTA text"),
]

fail = 0
for fg, bg, min_r, what in checks:
    r = ratio(fg, bg)
    mark = "OK " if r >= min_r else "FAIL"
    if r < min_r:
        fail += 1
    print(f"{mark} {r:5.2f}:1 (min {min_r}) {what}")

print(f"\n{'ALL PASS' if not fail else f'{fail} FAILURES'}")
