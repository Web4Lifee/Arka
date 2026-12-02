import { useMemo } from 'react';

import { startSeason } from '@/db/actions';
import { usePeople, useSeasons, useSettings } from '@/db/queries';
import { formatMoney } from '@/lib/format';
import { confirm, haptic, notify, showError } from '@/lib/platform';
import {
  activeSeasonYear,
  currentSeason,
  nextSeasonDate,
  nextSeasonYear,
  seasonRange,
  seasonShort,
} from '@/lib/season';
import type { SeasonRecord, Settings } from '@/lib/types';

export type SeasonInfo = {
  current?: SeasonRecord;
  active: number;
  nextYear: number;
  nextDate: Date;
  label: (year: number) => string;
  range: (year: number) => string;
};

export function buildSeasonInfo(seasons: SeasonRecord[], settings: Settings): SeasonInfo {
  const monthOf = (year: number) => seasons.find((s) => s.year === year)?.month ?? settings.seasonStartMonth;
  return {
    current: currentSeason(seasons),
    active: activeSeasonYear(seasons, settings),
    nextYear: nextSeasonYear(seasons, settings),
    nextDate: nextSeasonDate(seasons, settings),
    label: (year) => seasonShort(year, monthOf(year)),
    range: (year) => seasonRange(year, monthOf(year), seasons.find((s) => s.year === year + 1)?.month),
  };
}

export function useSeasonInfo(): SeasonInfo {
  const seasons = useSeasons();
  const settings = useSettings();
  return useMemo(() => buildSeasonInfo(seasons, settings), [seasons, settings]);
}

export function useStartSeason() {
  const peopleCount = usePeople().length;
  const fee = useSettings().annualFee;
  const info = useSeasonInfo();

  return async () => {
    const label = info.label(info.nextYear);
    const ok = await confirm({
      title: `Të fillojë sezoni ${label}?`,
      message:
        `Do të krijohet një fletëpagesë e papaguar (${formatMoney(fee)}) për ` +
        `${peopleCount === 1 ? '1 person' : `secilin nga ${peopleCount} personat`}.` +
        (info.current ? ` Sezoni ${info.label(info.current.year)} mbyllet.` : ''),
      confirmText: 'Fillo sezonin',
    });
    if (!ok) return;
    try {
      const { created } = startSeason();
      haptic.success();
      notify(`Sezoni ${label} filloi`, `U krijuan ${created} fletëpagesa të papaguara.`);
    } catch (e) {
      showError(e);
    }
  };
}
