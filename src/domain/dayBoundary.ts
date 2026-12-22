export function getLearningDay(date: Date, boundaryHour = 4): string {
  const shifted = new Date(date.getTime());
  shifted.setHours(shifted.getHours() - boundaryHour);
  const year = shifted.getFullYear();
  const month = String(shifted.getMonth() + 1).padStart(2, '0');
  const day = String(shifted.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseLearningDayToNoon(dayStr: string): Date {
  const [y, m, d] = dayStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function diffLearningDays(olderDay: string, newerDay: string): number {
  const a = parseLearningDayToNoon(olderDay).getTime();
  const b = parseLearningDayToNoon(newerDay).getTime();
  return Math.round((b - a) / (24 * 60 * 60 * 1000));
}

export function isRestDay(dateOrDay: Date | string, restDays: number[], boundaryHour = 4): boolean {
  if (restDays.length === 0 || restDays.length >= 7) return false;
  const date =
    typeof dateOrDay === 'string'
      ? parseLearningDayToNoon(dateOrDay)
      : (() => {
          const d = new Date(dateOrDay.getTime());
          d.setHours(d.getHours() - boundaryHour);
          return d;
        })();
  return restDays.includes(date.getDay());
}

/**
 * Ensures scheduled due dates do not pile up on configured rest days,
 * balancing to the nearest non-rest study day.
 */
export function balanceOffRestDay(
  targetDate: Date,
  restDays: number[],
  boundaryHour = 4,
  preferDirection: 1 | -1 | 'alternate' = 'alternate',
  salt = 0
): Date {
  if (restDays.length === 0 || restDays.length >= 7) return targetDate;
  if (!isRestDay(targetDate, restDays, boundaryHour)) return targetDate;

  const dir = preferDirection === 'alternate' ? (salt % 2 === 0 ? 1 : -1) : preferDirection;
  for (let offset = 1; offset <= 14; offset++) {
    const candidateForward = new Date(targetDate.getTime() + offset * dir * 86400000);
    if (!isRestDay(candidateForward, restDays, boundaryHour)) {
      return candidateForward;
    }
    const candidateOpposite = new Date(targetDate.getTime() - offset * dir * 86400000);
    if (!isRestDay(candidateOpposite, restDays, boundaryHour)) {
      return candidateOpposite;
    }
  }
  return targetDate;
}

export function getTimePeriod(date: Date): 'morning' | 'afternoon' | 'evening' | 'night' {
  const h = date.getHours();
  if (h >= 5 && h < 12) return 'morning';
  if (h >= 12 && h < 17) return 'afternoon';
  if (h >= 17 && h < 22) return 'evening';
  return 'night';
}
