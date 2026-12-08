// Web Serial line transport (Electron grants the permission and picks the port in main.js).

export class SerialLink extends EventTarget {
  constructor() {
    super();
    this.port = null;
    this.reader = null;
    this.writer = null;
    this.pipe = null;
  }

  get available() { return 'serial' in navigator; }
  get connected() { return !!this.port; }

  async connect(baudRate = 921600) {
    if (!this.available) throw new Error('Web Serial is not available in this environment');
    const port = await navigator.serial.requestPort();
    await port.open({ baudRate, bufferSize: 65536 });
    this.port = port;
    this.writer = port.writable.getWriter();
    const info = port.getInfo ? port.getInfo() : {};
    this.dispatchEvent(new CustomEvent('open', { detail: info }));
    this._readLoop();
  }

  async _readLoop() {
    const decoder = new TextDecoderStream();
    this.pipe = this.port.readable.pipeTo(decoder.writable).catch(() => {});
    this.reader = decoder.readable.getReader();
    let buf = '';
    try {
      for (;;) {
        const { value, done } = await this.reader.read();
        if (done) break;
        buf += value;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).replace(/\r$/, '');
          buf = buf.slice(i + 1);
          if (line) this.dispatchEvent(new CustomEvent('line', { detail: line }));
        }
        if (buf.length > 8192) buf = '';
      }
    } catch (err) {
      this.dispatchEvent(new CustomEvent('error', { detail: err }));
    } finally {
      await this._teardown();
    }
  }

  async send(cmd) {
    if (!this.writer) return;
    await this.writer.write(new TextEncoder().encode(cmd + '\n'));
  }

  async disconnect() {
    try { await this.reader?.cancel(); } catch { /* ignore */ }
  }

  async _teardown() {
    try { this.reader?.releaseLock(); } catch { /* ignore */ }
    try { await this.pipe; } catch { /* ignore */ }
    try { this.writer?.releaseLock(); } catch { /* ignore */ }
    try { await this.port?.close(); } catch { /* ignore */ }
    const wasOpen = !!this.port;
    this.port = this.reader = this.writer = this.pipe = null;
    if (wasOpen) this.dispatchEvent(new Event('close'));
  }
}
