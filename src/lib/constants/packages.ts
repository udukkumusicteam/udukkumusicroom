export type PackageCode = 'casual' | 'habit_8_day' | 'habit_12_day' | 'habit_24_day';

/** Catalogue copied from the supplied UMR brochure; amounts are stored as INR paise. */
export const PACKAGES: ReadonlyArray<{
  code: PackageCode;
  name: string;
  monthlyFeePaise: number;
  sessionsPerWeek: number | null;
}> = [
  { code: 'casual', name: 'Casual', monthlyFeePaise: 0, sessionsPerWeek: null },
  { code: 'habit_8_day', name: 'Habit 8-Day', monthlyFeePaise: 79_900, sessionsPerWeek: 2 },
  { code: 'habit_12_day', name: 'Habit 12-Day', monthlyFeePaise: 99_900, sessionsPerWeek: 3 },
  { code: 'habit_24_day', name: 'Habit 24-Day', monthlyFeePaise: 189_900, sessionsPerWeek: 6 },
];
