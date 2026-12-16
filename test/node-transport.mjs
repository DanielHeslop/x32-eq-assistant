// UDP transport for Node tests (the app itself uses the Android plugin).
import dgram from 'node:dgram';
export function nodeTransport() {
  let sock = null, handler = () => {}, target = null;
  return {
    kind: 'node',
    open(host, port) {
      target = { host, port };
      sock = dgram.createSocket('udp4');
      sock.on('message', (b) => handler(new Uint8Array(b)));
      return new Promise((r) => sock.bind(0, '127.0.0.1', () => r({ boundToWifi: null })));
    },
    send(bytes) { sock?.send(bytes, target.port, target.host); },
    close() { sock?.close(); sock = null; },
    onPacket(fn) { handler = fn; },
  };
}
