import pool from '../config/database.js';
import { getNoteReminders, saveAiHistory } from './ai.service.js';

const timeZone = 'Asia/Jakarta';
const scheduledTime = process.env.REMINDER_TIME || '09:00';

function localDateAndTime(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return { day: `${values.year}-${values.month}-${values.day}`, time: `${values.hour}:${values.minute}` };
}

export function startDailyReminderScheduler() {
  let running = false;
  const checkSchedule = async () => {
    if (running) return;
    const { day, time } = localDateAndTime();
    if (time < scheduledTime) return;
    running = true;
    try {
      const [[row]] = await pool.execute(
        `SELECT COUNT(*) AS count FROM ai_history
         WHERE service = 'daily-reminder' AND DATE(DATE_ADD(created_at, INTERVAL 7 HOUR)) = ?`,
        [day]
      );
      if (Number(row.count) > 0) return;
      const reminder = await getNoteReminders();
      await saveAiHistory(
        'daily-reminder',
        `Jadwal harian ${day} ${scheduledTime} (${timeZone})`,
        reminder,
        'rules',
        `Scheduler harian ${timeZone}`
      );
      console.info(`Pengingat harian dibuat untuk ${day} (${timeZone}).`);
    } catch (error) {
      console.error('Scheduler pengingat harian gagal:', error.message);
    } finally {
      running = false;
    }
  };

  void checkSchedule();
  const timer = setInterval(() => void checkSchedule(), 30_000);
  return () => clearInterval(timer);
}
