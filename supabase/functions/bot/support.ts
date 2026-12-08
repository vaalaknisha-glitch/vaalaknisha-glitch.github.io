// ---------- поддержка (08.12.2026): всё, что не команда, пишется в таблицу inbox; админы из bot_admins отвечают /reply <id> <текст> ----------
// Вставлено в onUpdate (ветка «не админ») вместо forwardMessage. SQL: supabase/sql/inbox.sql
const SUP_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUP_KEY = Deno.env.get('SUPABASE_SECRET_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
async function supRpc(fn: string, args: Record<string, unknown>) {
  const h: Record<string, string> = { apikey: SUP_KEY, 'Content-Type': 'application/json' };
  if (SUP_KEY.startsWith('eyJ')) h.Authorization = 'Bearer ' + SUP_KEY;
  const r = await fetch(`${SUP_URL}/rest/v1/rpc/${fn}`, { method: 'POST', headers: h, body: JSON.stringify(args) });
  const t = await r.text();
  if (!r.ok) throw new Error(`rpc ${fn} ${r.status} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}
const SUP_MEDIA: [string, string][] = [['photo', 'фото'], ['video', 'видео'], ['voice', 'голосовое'], ['video_note', 'кружок'], ['audio', 'аудио'],
  ['document', 'файл'], ['sticker', 'стикер'], ['animation', 'гифка'], ['contact', 'контакт'], ['location', 'геопозиция'], ['poll', 'опрос']];
async function support(m: any, label: string, ack = true) {
  const fu = m.from || {};
  const t = String(m.text || '');
  const rm = /^\/reply(?:@\w+)?\s+#?(\d+)\s+([\s\S]+)$/.exec(t);
  // ответ свайпом на уведомление: номер берём из него
  const ref = t && !t.startsWith("/") && m.reply_to_message && /#(\d+) от /.exec(String(m.reply_to_message.text || m.reply_to_message.caption || ''));
  if (rm || ref) {
    const id = Number(rm ? rm[1] : ref![1]), text = (rm ? rm[2] : t).trim();
    const r = await supRpc('inbox_reply', { p_admin: fu.id, p_id: id, p_text: text });
    if (r?.error === 'not_admin') { if (rm) return; }  // чужой /reply молча игнорируем; обычный ответ свайпом — как сообщение
    else {
      if (r?.error) { await tg('sendMessage', { chat_id: m.chat.id, text: `Не нашёл сообщение #${id}` }); return; }
      const s = await tg('sendMessage', { chat_id: r.tg, text: `💬 Ответ поддержки:\n\n${text}` });
      await tg('sendMessage', { chat_id: m.chat.id, text: s.ok ? `✅ Отправлено на #${id}` : `⚠️ Не доставлено на #${id}: ${s.description || 'ошибка'}` });
      return;
    }
  }
  if (t.startsWith('/')) return;  // неизвестные команды не сохраняем
  const kind = SUP_MEDIA.find(([k]) => m[k]);
  const body = (t || String(m.caption || '') || '').trim();
  const full = kind ? `[${kind[1]}]${body ? ' ' + body : ''}` : body;
  if (!full) return;
  const nm = [fu.first_name, fu.last_name].filter(Boolean).join(' ').slice(0, 60) || 'Без имени';
  const r = await supRpc('inbox_add', { p_tg: fu.id, p_name: nm, p_username: fu.username || null, p_body: full });
  if (!r?.id || r.n > 20) return;  // антиспам: больше 20 за сутки молча копим
  if (ack) await tg('sendMessage', { chat_id: m.chat.id, text: 'Передали, ответим здесь же 🙌' });
  for (const a of (r.admins || []) as number[]) {
    if (a === fu.id) continue;
    await tg('sendMessage', { chat_id: a, link_preview_options: { is_disabled: true },
      text: `📩 ${label} #${r.id} от ${nm}${fu.username ? ' (@' + fu.username + ')' : ''}, id ${fu.id}\n\n${full.slice(0, 3500)}\n\nОтветить: /reply ${r.id} текст (или свайпом ответь на это сообщение)` });
    if (kind) await tg('copyMessage', { chat_id: a, from_chat_id: m.chat.id, message_id: m.message_id }).catch(() => null);
  }
}

