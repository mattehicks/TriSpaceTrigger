"""Print raw serial lines from the TriSpace board. Usage: raw.py [COM7] [mode]  (mode default: stats)"""
import sys, time, serial
port = sys.argv[1] if len(sys.argv) > 1 else 'COM7'
mode = sys.argv[2] if len(sys.argv) > 2 else 'stats'
s = serial.Serial(port, 921600, timeout=0.1)
time.sleep(0.2)
for c in (f'mode {mode}', 'period 100', 'info'):
    s.write((c + '\n').encode()); time.sleep(0.05)
print(f'--- {port} mode {mode}, Ctrl+C to quit ---', flush=True)
last = time.time()
try:
    while True:
        l = s.readline().decode(errors='replace').rstrip()
        if l:
            print(l, flush=True); last = time.time()
        elif time.time() - last > 2:
            print('--- no data for 2 s, resending mode ---', flush=True)
            s.write(f'mode {mode}\nperiod 100\n'.encode()); last = time.time()
except KeyboardInterrupt:
    s.write(b'mode hits\n')
