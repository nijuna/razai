import { useEffect, useMemo, useState } from 'react';
import type { FocusPreset, Settings } from '@core/types';
import { isValidTimeZone } from '@core/time';
import { useWorkspace } from '@data/WorkspaceContext';
import { Button, Card, Field, Input, Select } from '@ui/index';
import { hhmmToMinutes, minutesToHHMM } from '@features/common/time';
import { useSettings } from '@features/common/useSettings';

// Display Monday first; values are stored Sunday (0) to Saturday (6).
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

interface Draft {
  hours: string[];
  start: string;
  end: string;
  timeZone: string;
  focusPreset: FocusPreset;
}

const toDraft = (s: Settings): Draft => ({
  hours: s.capacityMinByWeekday.map((m) => String(m / 60)),
  start: minutesToHHMM(s.workingHours.startMin),
  end: minutesToHHMM(s.workingHours.endMin),
  timeZone: s.timeZone,
  focusPreset: s.focusPreset,
});

export function PlannerSettingsCard() {
  const { repos } = useWorkspace();
  const settings = useSettings();
  const [d, setD] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (settings) setD(toDraft(settings));
  }, [settings]);
  const zones = useMemo(() => {
    try {
      return Intl.supportedValuesOf('timeZone');
    } catch {
      return [];
    }
  }, []);
  if (!settings || !d) return null;

  const save = async () => {
    const e: Record<string, string> = {};
    const caps = d.hours.map((h) => Number(h));
    caps.forEach((h, i) => {
      if (!Number.isFinite(h) || h < 0 || h > 16 || Math.round(h * 2) !== h * 2) e[`h${i}`] = '0–16 h, in 0.5 h steps';
    });
    const start = hhmmToMinutes(d.start);
    const end = hhmmToMinutes(d.end);
    if (start === undefined || end === undefined || end <= start) e.hours = 'The working day must end after it starts.';
    if (!isValidTimeZone(d.timeZone)) e.timeZone = 'Enter a valid IANA time zone, such as Asia/Karachi.';
    setErrors(e);
    if (Object.keys(e).length) return;
    await repos.settings.save({
      ...settings,
      capacityMinByWeekday: caps.map((h) => Math.round(h * 60)),
      workingHours: { startMin: start!, endMin: end! },
      timeZone: d.timeZone,
      focusPreset: d.focusPreset,
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <Card
      title="Planner and Load Balancer"
      meta="Daily capacity is the focused study time you can sustain. The Cognitive Load Index compares each day's load with it."
      actions={
        <>
          {saved && <span className="text-xs text-muted">Saved</span>}
          <Button size="sm" variant="primary" onClick={() => void save()}>
            Save
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="flex flex-col gap-4"
      >
        <fieldset>
          <legend className="mb-2 text-xs text-muted">Capacity per weekday (hours)</legend>
          <div className="grid grid-cols-7 gap-2">
            {WEEKDAY_ORDER.map((wd) => (
              <Field key={wd} label={WEEKDAY_NAMES[wd]!.slice(0, 3)} error={errors[`h${wd}`]}>
                {(id) => (
                  <Input
                    id={id}
                    type="number"
                    min={0}
                    max={16}
                    step={0.5}
                    className="font-mono"
                    aria-label={`${WEEKDAY_NAMES[wd]} capacity in hours`}
                    value={d.hours[wd]}
                    onChange={(e) => setD({ ...d, hours: d.hours.map((h, i) => (i === wd ? e.target.value : h)) })}
                  />
                )}
              </Field>
            ))}
          </div>
        </fieldset>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="Working day starts" error={errors.hours}>
            {(id) => <Input id={id} type="time" step={1800} value={d.start} onChange={(e) => setD({ ...d, start: e.target.value })} />}
          </Field>
          <Field label="Working day ends">
            {(id) => <Input id={id} type="time" step={1800} value={d.end} onChange={(e) => setD({ ...d, end: e.target.value })} />}
          </Field>
          <Field label="Time zone" error={errors.timeZone}>
            {(id) => (
              <>
                <Input id={id} list={`${id}-zones`} value={d.timeZone} onChange={(e) => setD({ ...d, timeZone: e.target.value })} />
                <datalist id={`${id}-zones`}>
                  {zones.map((z) => (
                    <option key={z} value={z} />
                  ))}
                </datalist>
              </>
            )}
          </Field>
          <Field label="Focus timer preset">
            {(id) => (
              <Select id={id} value={d.focusPreset} onChange={(e) => setD({ ...d, focusPreset: e.target.value as FocusPreset })}>
                <option value="25/5">25 / 5 minutes</option>
                <option value="50/10">50 / 10 minutes</option>
              </Select>
            )}
          </Field>
        </div>
        <button type="submit" hidden />
      </form>
    </Card>
  );
}
