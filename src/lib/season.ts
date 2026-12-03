import { MONTHS, MONTHS_SHORT } from './format';
import type { SeasonRecord, Settings } from './types';

export function seasonStart(season: number, startMonth: number): Date {
  return new Date(season, startMonth, 1);
}

export function currentSeason(seasons: SeasonRecord[]): SeasonRecord | undefined {
  let latest: SeasonRecord | undefined;
  for (const s of seasons) if (!latest || s.year > latest.year) latest = s;
  return latest;
}

export function nextSeasonYear(seasons: SeasonRecord[], settings: Settings): number {
  const current = currentSeason(seasons);
  return current ? current.year + 1 : settings.seasonStartYear;
}

export function nextSeasonDate(seasons: SeasonRecord[], settings: Settings): Date {
  return seasonStart(nextSeasonYear(seasons, settings), settings.seasonStartMonth);
}

// Before the first season starts, payments already count towards it.
export function activeSeasonYear(seasons: SeasonRecord[], settings: Settings): number {
  return currentSeason(seasons)?.year ?? settings.seasonStartYear;
}

export function seasonOfDate(date: Date, seasons: SeasonRecord[], settings: Settings): number {
  let found: SeasonRecord | undefined;
  for (const s of seasons) {
    if (seasonStart(s.year, s.month) <= date && (!found || s.year > found.year)) found = s;
  }
  return found?.year ?? activeSeasonYear(seasons, settings);
}

export function seasonShort(season: number, startMonth: number): string {
  if (startMonth === 0) return String(season);
  return `${season}/${String((season + 1) % 100).padStart(2, '0')}`;
}

export function seasonRange(season: number, startMonth: number, nextStartMonth = startMonth): string {
  const endMonth = (nextStartMonth + 11) % 12;
  const endYear = nextStartMonth === 0 ? season : season + 1;
  return `${MONTHS_SHORT[startMonth]} ${season} – ${MONTHS_SHORT[endMonth]} ${endYear}`;
}

export function seasonStartLabel(season: number, startMonth: number): string {
  return `${MONTHS[startMonth]} 1, ${season}`;
}
