// Live view. The video goes straight between the two phones over WebRTC, which is always encrypted.
// PeerJS's free public server only introduces them. The viewer proves it knows the key over the
// encrypted data channel before the camera sends any video.
const PEER_OPTIONS = window.WINDOW_WATCH_PEER || {};

class LiveCamera {
  constructor(id, key, getStream, onCount) {
    Object.assign(this, { id, key, getStream, onCount, calls: new Set(), closed: false });
    this.open();
  }
  open() {
    if (this.closed) return;
    const peer = this.peer = new Peer(this.id, PEER_OPTIONS);
    let retry;
    const again = () => {
      if (retry || this.closed) return;
      retry = setTimeout(() => { peer.destroy(); this.open(); }, 10000);
    };
    peer.on('disconnected', again);      // calls in progress carry on until the reopen
    peer.on('error', e => { if (e.type !== 'peer-unavailable') again(); });
    peer.on('connection', c => {
      const giveUp = setTimeout(() => c.close(), 10000);
      c.on('data', msg => {
        const stream = this.getStream();
        if (typeof msg !== 'string' || msg !== this.key || !stream || this.calls.size >= 3) {
          c.send('no'); setTimeout(() => c.close(), 500); return;
        }
        clearTimeout(giveUp);
        const call = peer.call(c.peer, stream);
        this.calls.add(call); this.onCount(this.calls.size);
        const gone = () => { if (this.calls.delete(call)) { call.close(); this.onCount(this.calls.size); } };
        call.on('close', gone); call.on('error', gone); c.on('close', gone);
        call.peerConnection.addEventListener('iceconnectionstatechange', () => {
          if (/failed|closed/.test(call.peerConnection.iceConnectionState)) gone();
        });
      });
    });
  }
  dropViewers() { for (const c of [...this.calls]) c.close(); }
  close() { this.closed = true; this.dropViewers(); this.peer.destroy(); }
}

function startViewer(id, key, video, say) {
  let peer, last = 0, lastTime = -1, tries = 0;
  const connect = () => {
    if (peer) peer.destroy();
    last = Date.now(); lastTime = -1; tries++;
    say(tries > 2 ? 'Still trying. Check that the camera phone is on and watching.' : 'Connecting to your camera…');
    peer = new Peer(PEER_OPTIONS);
    peer.on('open', () => {
      const c = peer.connect(id, { reliable: true });
      c.on('open', () => c.send(key));
      c.on('data', m => { if (m === 'no') say('The camera is off, or this link is out of date.'); });
    });
    peer.on('call', call => {
      if (call.peer !== id) return;
      call.answer();
      call.on('stream', s => { video.srcObject = s; video.play().catch(() => say('Tap to play')); });
    });
  };
  document.addEventListener('click', () => video.play().catch(() => {}));
  // Reconnect whenever the picture stops moving.
  setInterval(() => {
    if (document.hidden) { last = Date.now(); return; }
    if (video.currentTime !== lastTime && video.srcObject) {
      lastTime = video.currentTime; last = Date.now(); tries = 0; say('');
    } else if (Date.now() - last > 15000) connect();
  }, 1000);
  connect();
}
