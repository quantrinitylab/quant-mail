import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ArrowLeft, Calendar } from 'lucide-react-native';
import { makeStyles, useTheme, type ThemeColors } from '../../theme/ThemeProvider';
import { radii, spacing, typography } from '../../theme/spacing';
import { formatScheduledAt } from '../../lib/mail-utils';
import { ComposeSheet } from './ComposeSheet';

const ITEM_HEIGHT = 36;
const VISIBLE_ROWS = 5;
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export interface SchedulePreset {
  id: string;
  label: string;
  date: Date;
}

function atTime(base: Date, hours: number, minutes: number): Date {
  const next = new Date(base);
  next.setHours(hours, minutes, 0, 0);
  return next;
}

export function schedulePresets(now: Date = new Date()): SchedulePreset[] {
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const monday = new Date(now);
  const untilMonday = ((8 - monday.getDay()) % 7) || 7;
  monday.setDate(now.getDate() + untilMonday);
  return [
    { id: 'tomorrow-morning', label: 'Tomorrow morning', date: atTime(tomorrow, 8, 0) },
    { id: 'tomorrow-afternoon', label: 'Tomorrow afternoon', date: atTime(tomorrow, 13, 0) },
    { id: 'monday-morning', label: 'Monday morning', date: atTime(monday, 8, 0) },
  ];
}

function daysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}

interface WheelColumnProps {
  items: string[];
  index: number;
  onChange: (index: number) => void;
  flex?: number;
  label: string;
}

function WheelColumn({ items, index, onChange, flex, label }: WheelColumnProps): React.ReactNode {
  const styles = useStyles();
  const ref = useRef<any>(null);
  const mounted = useRef(false);

  useEffect(() => {
    const animated = mounted.current;
    mounted.current = true;
    const timer = setTimeout(() => {
      ref.current?.scrollTo({ y: index * ITEM_HEIGHT, animated });
    }, 0);
    return () => clearTimeout(timer);
  }, [index, items.length]);

  const settle = (event: any): void => {
    const offset: number = event?.nativeEvent?.contentOffset?.y ?? 0;
    const next = Math.max(0, Math.min(items.length - 1, Math.round(offset / ITEM_HEIGHT)));
    if (next !== index) onChange(next);
  };

  return (
    <ScrollView
      ref={ref}
      style={[styles.wheel, { flex: flex ?? 1 }]}
      showsVerticalScrollIndicator={false}
      snapToInterval={ITEM_HEIGHT}
      decelerationRate="fast"
      onMomentumScrollEnd={settle}
      onScrollEndDrag={settle}
      contentContainerStyle={{ paddingVertical: ITEM_HEIGHT * Math.floor(VISIBLE_ROWS / 2) }}
      accessibilityLabel={label}
      nestedScrollEnabled
    >
      {items.map((item, itemIndex) => (
        <TouchableOpacity
          key={`${itemIndex}-${item}`}
          style={styles.wheelItem}
          onPress={() => onChange(itemIndex)}
          accessibilityRole="button"
          accessibilityLabel={`${label} ${item}`}
          accessibilityState={{ selected: itemIndex === index }}
        >
          <Text style={[styles.wheelText, itemIndex === index && styles.wheelTextActive]}>{item}</Text>
        </TouchableOpacity>
      ))}
    </ScrollView>
  );
}

export interface ScheduleSheetProps {
  visible: boolean;
  onClose: () => void;
  onSchedule: (iso: string) => void;
}

type Page = 'presets' | 'custom';
type Picker = 'date' | 'time';

export function ScheduleSheet({ visible, onClose, onSchedule }: ScheduleSheetProps): React.ReactNode {
  const styles = useStyles();
  const { colors } = useTheme();
  const [page, setPage] = useState<Page>('presets');
  const [picker, setPicker] = useState<Picker>('time');
  const [now, setNow] = useState<Date>(new Date());
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [day, setDay] = useState(now.getDate());
  const [hour12, setHour12] = useState(9);
  const [minute, setMinute] = useState(0);
  const [pm, setPm] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const current = new Date();
    const start = new Date(current);
    start.setDate(current.getDate() + 1);
    setNow(current);
    setPage('presets');
    setPicker('time');
    setYear(start.getFullYear());
    setMonth(start.getMonth());
    setDay(start.getDate());
    setHour12(9);
    setMinute(0);
    setPm(false);
  }, [visible]);

  const presets = useMemo(() => schedulePresets(now), [now]);

  const maxDay = daysInMonth(year, month);
  const safeDay = Math.min(day, maxDay);
  const hour24 = (hour12 % 12) + (pm ? 12 : 0);
  const chosen = new Date(year, month, safeDay, hour24, minute, 0, 0);
  const inFuture = chosen.getTime() > Date.now();

  const years = [now.getFullYear(), now.getFullYear() + 1, now.getFullYear() + 2];
  const dayItems = Array.from({ length: maxDay }, (_unused, i) => String(i + 1));
  const hourItems = Array.from({ length: 12 }, (_unused, i) => String(i + 1));
  const minuteItems = Array.from({ length: 60 }, (_unused, i) => (i < 10 ? `0${i}` : String(i)));

  const dateLabel = `${MONTHS[month] ?? ''} ${safeDay}${year !== now.getFullYear() ? `, ${year}` : ''}`;
  const timeLabel = `${hour12}:${minute < 10 ? `0${minute}` : minute} ${pm ? 'PM' : 'AM'}`;

  if (page === 'custom') {
    return (
      <ComposeSheet visible={visible} onClose={onClose} dismissLabel="Dismiss custom date">
        <View style={styles.customHeader}>
          <TouchableOpacity
            style={styles.back}
            onPress={() => setPage('presets')}
            accessibilityRole="button"
            accessibilityLabel="Back to schedule options"
          >
            <ArrowLeft size={18} color={colors.textSecondary} />
          </TouchableOpacity>
          <Text style={styles.customTitle}>Custom date</Text>
          <TouchableOpacity
            style={styles.scheduleAction}
            onPress={() => onSchedule(chosen.toISOString())}
            disabled={!inFuture}
            accessibilityRole="button"
            accessibilityLabel="Schedule send"
            accessibilityState={{ disabled: !inFuture }}
          >
            <Text style={[styles.scheduleActionText, !inFuture && styles.scheduleActionDisabled]}>Schedule</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          style={[styles.valueRow, picker === 'date' && styles.valueRowActive]}
          onPress={() => setPicker('date')}
          accessibilityRole="button"
          accessibilityLabel={`Date ${dateLabel}`}
        >
          <Text style={styles.valueLabel}>Date</Text>
          <Text style={styles.valueText}>{dateLabel}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.valueRow, picker === 'time' && styles.valueRowActive]}
          onPress={() => setPicker('time')}
          accessibilityRole="button"
          accessibilityLabel={`Time ${timeLabel}`}
        >
          <Text style={styles.valueLabel}>Time</Text>
          <Text style={styles.valueText}>{timeLabel}</Text>
        </TouchableOpacity>

        <View style={styles.wheelBox}>
          <View pointerEvents="none" style={styles.wheelHighlight} />
          {picker === 'date' ? (
            <View style={styles.wheelRow}>
              <WheelColumn label="Month" flex={2} items={MONTHS} index={month} onChange={setMonth} />
              <WheelColumn label="Day" items={dayItems} index={safeDay - 1} onChange={(i: number) => setDay(i + 1)} />
              <WheelColumn
                label="Year"
                flex={1.3}
                items={years.map(String)}
                index={Math.max(0, years.indexOf(year))}
                onChange={(i: number) => setYear(years[i] ?? year)}
              />
            </View>
          ) : (
            <View style={styles.wheelRow}>
              <WheelColumn label="Hour" items={hourItems} index={hour12 - 1} onChange={(i: number) => setHour12(i + 1)} />
              <WheelColumn label="Minute" items={minuteItems} index={minute} onChange={setMinute} />
              <WheelColumn
                label="Period"
                items={['AM', 'PM']}
                index={pm ? 1 : 0}
                onChange={(i: number) => setPm(i === 1)}
              />
            </View>
          )}
        </View>
        {!inFuture ? <Text style={styles.pastNote}>Pick a time in the future.</Text> : null}
      </ComposeSheet>
    );
  }

  return (
    <ComposeSheet visible={visible} onClose={onClose} dismissLabel="Dismiss schedule options">
      <Text style={styles.title}>Schedule send</Text>
      {presets.map((preset) => (
        <TouchableOpacity
          key={preset.id}
          style={styles.presetRow}
          onPress={() => onSchedule(preset.date.toISOString())}
          accessibilityRole="button"
          accessibilityLabel={`${preset.label}, ${formatScheduledAt(preset.date.toISOString())}`}
        >
          <Text style={styles.presetLabel}>{preset.label}</Text>
          <Text style={styles.presetTime}>{formatScheduledAt(preset.date.toISOString())}</Text>
        </TouchableOpacity>
      ))}
      <TouchableOpacity
        style={[styles.presetRow, styles.customRow]}
        onPress={() => setPage('custom')}
        accessibilityRole="button"
        accessibilityLabel="Custom date, pick a date and time"
      >
        <View style={styles.customRowText}>
          <Text style={styles.presetLabel}>Custom date</Text>
          <Text style={styles.presetTime}>Pick a date and time</Text>
        </View>
        <Calendar size={18} color={colors.accent} />
      </TouchableOpacity>
    </ComposeSheet>
  );
}

const useStyles = makeStyles((colors: ThemeColors) => StyleSheet.create({
  title: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
    marginBottom: spacing.sm,
  },
  presetRow: {
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xs,
  },
  presetLabel: {
    color: colors.text,
    fontSize: typography.fontSizes.md,
  },
  presetTime: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
    marginTop: 2,
  },
  customRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.xs,
    paddingHorizontal: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.accent,
  },
  customRowText: {
    flex: 1,
  },
  customHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  back: {
    paddingRight: spacing.sm,
    paddingVertical: spacing.xs,
  },
  customTitle: {
    flex: 1,
    color: colors.text,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.semibold,
  },
  scheduleAction: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radii.full,
  },
  scheduleActionText: {
    color: colors.accent,
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.semibold,
  },
  scheduleActionDisabled: {
    color: colors.textDisabled,
  },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  valueRowActive: {
    borderColor: colors.accent,
  },
  valueLabel: {
    color: colors.text,
    fontSize: typography.fontSizes.base,
  },
  valueText: {
    color: colors.text,
    fontSize: typography.fontSizes.base,
  },
  wheelBox: {
    marginTop: spacing.md,
    height: ITEM_HEIGHT * VISIBLE_ROWS,
    borderRadius: radii.lg,
    backgroundColor: colors.surfaceElevated,
    overflow: 'hidden',
  },
  wheelRow: {
    flex: 1,
    flexDirection: 'row',
    paddingHorizontal: spacing.md,
  },
  wheelHighlight: {
    position: 'absolute',
    left: spacing.sm,
    right: spacing.sm,
    top: ITEM_HEIGHT * Math.floor(VISIBLE_ROWS / 2),
    height: ITEM_HEIGHT,
    borderRadius: radii.md,
    backgroundColor: colors.accentSubtle,
  },
  wheel: {
    height: ITEM_HEIGHT * VISIBLE_ROWS,
  },
  wheelItem: {
    height: ITEM_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wheelText: {
    color: colors.muted,
    fontSize: typography.fontSizes.md,
  },
  wheelTextActive: {
    color: colors.text,
    fontWeight: typography.fontWeights.semibold,
  },
  pastNote: {
    color: colors.danger,
    fontSize: typography.fontSizes.sm,
    marginTop: spacing.sm,
  },
}));
