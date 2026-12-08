"""Live level meter for the TriSpace M1 firmware.

Puts the board in stats mode (50 ms period) and redraws one bar per input:
  bar   = max ADC counts in the last 50 ms (0..4095)
  hold  = highest max in the last 2 s (|)
  avg   = mean level
GPIO12 and the pinscan pins show edge counts since start.

Run:  ~/.platformio/penv/Scripts/python.exe tools/levels.py [COM7]
Ctrl+C to quit (board is returned to hits mode).
"""
import os, re, sys, time, collections
import serial

PORT = sys.argv[1] if len(sys.argv) > 1 else 'COM7'
WIDTH = 60
HOLD_S = 2.0
RE_CH = re.compile(r'g(\d+)\s+(\d+)/\s*(\d+)/\s*(\d+)')
RE_DIG = re.compile(r'g12 lvl=(\d) rise=(\d+)')
RE_RATE = re.compile(r'S\s+([\d.]+)Hz bad=(\d+) ovf=(\d+)')

os.system('')  # enable ANSI escapes in the Windows console
s = serial.Serial(PORT, 921600, timeout=0.05)

def start_stats():
    for c in ('mode stats', 'period 50'):
        s.write((c + '\n').encode()); time.sleep(0.05)

time.sleep(0.2)
start_stats()
last_s = time.time()

hold = collections.defaultdict(lambda: collections.deque())  # g -> (t, max)
rises12 = 0
pins = collections.Counter()
rate = ''
print('\x1b[2J', end='')
try:
    while True:
        l = s.readline().decode(errors='replace').strip()
        now = time.time()
        if now - last_s > 1.0:  # board rebooted or missed the command
            start_stats()
            last_s = now
        if not l:
            continue
        if l.startswith('S '):
            last_s = now
        if l.startswith('P'):
            for p, n in re.findall(r'(\d+):(\d+)', l):
                pins[p] += int(n)
            continue
        if not l.startswith('S '):
            continue
        m = RE_RATE.match(l)
        if m:
            rate = f'{float(m[1]):.0f} Hz/ch  bad={m[2]} ovf={m[3]}'
        dm = RE_DIG.search(l)
        if dm:
            rises12 += int(dm[2])
        out = [f'\x1b[H TriSpace levels  {PORT}  {rate}\x1b[K', '\x1b[K']
        for g, mn, av, mx in RE_CH.findall(l):
            mx = int(mx)
            q = hold[g]
            q.append((now, mx))
            while q and now - q[0][0] > HOLD_S:
                q.popleft()
            pk = max(v for _, v in q)
            n = mx * WIDTH // 4095
            hp = min(WIDTH - 1, pk * WIDTH // 4095)
            bar = ['#'] * n + [' '] * (WIDTH - n)
            if hp >= n:
                bar[hp] = '|'
            out.append(f' g{g:<2} [{"".join(bar)}] max {mx:4d}  hold {pk:4d}  avg {int(av):4d}\x1b[K')
        out.append('\x1b[K')
        out.append(f' g12 level {dm[1] if dm else "?"}  rises {rises12}\x1b[K')
        out.append(' edges ' + '  '.join(f'{p}:{n}' for p, n in sorted(pins.items(), key=lambda x: int(x[0]))) + '\x1b[K')
        out.append('\x1b[K')
        out.append(' Ctrl+C to quit\x1b[K')
        print('\n'.join(out), end='', flush=True)
except KeyboardInterrupt:
    pass
finally:
    s.write(b'mode hits\n')
    s.close()
    print('\n')
