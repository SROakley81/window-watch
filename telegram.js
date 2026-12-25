// Telegram bot: sends alerts to one chat and takes commands from that chat only.
// Requests use FormData, which browsers send without a CORS preflight.
class Telegram {
  constructor(token, chat) { this.token = token; this.chat = chat; this.offset = 0; this.stopped = false; }

  async call(method, fields, ms = 30000) {
    const body = new FormData(), all = Object.entries(fields || {});
    for (const [k, v] of all) {
      if (v instanceof Blob) body.append(k, v, 'snapshot.jpg'); else body.append(k, String(v));
    }
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), ms);
    try {
      const r = await fetch(`https://api.telegram.org/bot${this.token}/${method}`, 
        // Telegram answers an empty form with a blank error 400, so a call without fields is a plain GET.
        all.length ? { method: 'POST', body, signal: stop.signal } : { signal: stop.signal });
      const j = await r.json().catch(() => ({ ok: false, error_code: r.status, description: `Telegram answered with error ${r.status}` }));
      if (!j.ok) {
        const e = new Error(j.description || 'Telegram refused the request');
        e.code = j.error_code; e.wait = j.parameters && j.parameters.retry_after;
        throw e;
      }
      return j.result;
    } finally { clearTimeout(timer); }
  }

  // With a live link, the photo carries a "Watch live" button. If Telegram refuses the button, the photo still goes.
  async photo(blob, caption, live) {
    const fields = { chat_id: this.chat, photo: blob, caption };
    if (live) {
      const reply_markup = JSON.stringify({ inline_keyboard: [[{ text: '🔴 Watch live', url: live }]] });
      try { return await this.call('sendPhoto', { ...fields, reply_markup }, 60000); }
      catch (e) { if (e.code !== 400) throw e; }
    }
    return this.call('sendPhoto', fields, 60000);
  }
  text(text, silent) { return this.call('sendMessage', { chat_id: this.chat, text, disable_notification: !!silent, disable_web_page_preview: true }); }

  // Hands every new message to onMessage until stop() is called.
  async listen(onMessage) {
    let backoff = 5;
    while (!this.stopped) {
      try {
        const updates = await this.call('getUpdates', { offset: this.offset, timeout: 25, allowed_updates: '["message"]' }, 40000);
        backoff = 5;
        for (const u of updates) {
          this.offset = u.update_id + 1;
          if (u.message && u.message.text && !this.stopped) await onMessage(u.message);
        }
      } catch (e) {
        if (e.code === 401) return;      // the token was revoked
        await new Promise(r => setTimeout(r, (e.wait || backoff) * 1000));
        backoff = Math.min(60, backoff * 2);
      }
    }
  }
  stop() { this.stopped = true; }
}
