import { randomUUID } from 'node:crypto';
import { AppError, dayInKyiv } from './validation.mjs';
export function memoryStore(seed = false) {
  const records = new Map();
  const copy = value => structuredClone(value);
  const store = {
    async count() { return records.size; },
    async insert(input) {
      const existing = records.get(input.id);
      if (existing) {
        if (existing.name !== input.name || existing.phone !== input.phone) throw new AppError(409, 'Заявка вже існує.');
        return copy(existing);
      }
      const created = input.created_at || new Date().toISOString();
      const value = { status: 'new', notes: '', appointment_local: null, source: 'website', version: 1,
        telegram_state: 'pending', telegram_attempts: 0, telegram_updated_at: null,
        ...input, created_at: created, created_day: dayInKyiv(new Date(created)), updated_at: created };
      records.set(value.id, value); return copy(value);
    },
    async get(id) { return records.has(id) ? copy(records.get(id)) : null; },
    async list({ from, to, status = '', q = '', offset = 0, limit = 50 }) {
      const all = [...records.values()].filter(r => r.created_day >= from && r.created_day <= to && (!status || r.status === status) && (r.name + ' ' + r.phone).toLocaleLowerCase('uk').includes(q.toLocaleLowerCase('uk'))).sort((a,b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
      return { leads: copy(all.slice(offset, offset + limit)), total: all.length };
    },
    async update(id, input) {
      const value = records.get(id);
      if (!value || value.version !== input.version) throw new AppError(409, 'Заявку вже змінив інший адміністратор. Оновіть її перед редагуванням.');
      Object.assign(value, input, { version: input.version + 1, updated_at: new Date().toISOString() }); return copy(value);
    },
    async stats({ from, to }) {
      const days = new Map();
      for (const value of records.values()) {
        if (value.created_day < from || value.created_day > to) continue;
        const row = days.get(value.created_day) || { day: value.created_day, total: 0, new_count: 0, processing: 0, booked: 0, declined: 0 };
        row.total++; row[value.status === 'new' ? 'new_count' : value.status]++; days.set(row.day, row);
      }
      return [...days.values()].sort((a,b) => a.day.localeCompare(b.day));
    },
    async claimTelegram(id, retry = false) {
      const value = records.get(id);
      if (!value || !(value.telegram_state === 'pending' || (retry && (['failed','unknown'].includes(value.telegram_state) || (value.telegram_state === 'sending' && Date.parse(value.telegram_updated_at) < Date.now() - 120000))))) return null;
      value.telegram_state = 'sending'; value.telegram_updated_at = new Date().toISOString(); value.telegram_attempts++; return copy(value);
    },
    async setTelegram(id, state) { const value = records.get(id); value.telegram_state = state; value.telegram_updated_at = new Date().toISOString(); },
  };
  if (seed) {
    const names = ['Олена К.', 'Марія П.', 'Василь М.', 'Наталія С.', 'Андрій Б.', 'Ірина Л.', 'Юрій Д.', 'Оксана Т.'];
    for (let i = 0; i < 36; i++) {
      const date = new Date(Date.now() - Math.floor(i / 3) * 86400000 - (i % 3) * 3600000);
      const status = i < 3 ? 'new' : ['booked','processing','booked','declined','new','booked'][i % 6];
      store.insert({ id: randomUUID(), name: names[i % names.length], phone: '+3805000000' + String(i).padStart(2, '0'), status,
        created_at: date.toISOString(), notes: i === 4 ? 'Передзвонити після 17:00.' : '',
        telegram_state: i === 0 ? 'failed' : 'sent', appointment_local: status === 'booked' ? dayInKyiv() + 'T15:30' : null });
    }
  }
  return store;
}
