import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSQLiteContext } from 'expo-sqlite';
import dayjs from 'dayjs';
import { useWallet } from '../context/WalletContext';
import { THEME, formatCompactVND, formatVND } from '../constants';
import * as queries from '../database/queries';
import { hapticLight } from '../utils/haptics';

interface SpendingCalendarCardProps {
  onSelectDate: (dateStr: string) => void;
}

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

export const SpendingCalendarCard: React.FC<SpendingCalendarCardProps> = ({
  onSelectDate,
}) => {
  const db = useSQLiteContext();
  const { transactions, isBalanceHidden } = useWallet();

  const [currentMonth, setCurrentMonth] = useState<string>(
    dayjs().format('YYYY-MM')
  );
  const [dailyTotals, setDailyTotals] = useState<
    Record<string, { income: number; expense: number }>
  >({});

  const loadMonthData = useCallback(async () => {
    try {
      const map = await queries.getMonthlyDailyTotals(db, currentMonth);
      setDailyTotals(map);
    } catch (err) {
      console.warn('[SpendingCalendarCard] Lỗi tải dữ liệu lịch tháng:', err);
    }
  }, [db, currentMonth]);

  useEffect(() => {
    loadMonthData();
  }, [loadMonthData, transactions]);

  const monthSummary = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const val of Object.values(dailyTotals)) {
      income += val.income;
      expense += val.expense;
    }
    return { income, expense };
  }, [dailyTotals]);

  const calendarCells = useMemo(() => {
    const start = dayjs(`${currentMonth}-01`);
    const daysInMonth = start.daysInMonth();
    // Monday = 0, ..., Sunday = 6
    const leadingEmpty = (start.day() + 6) % 7;

    const cells: Array<{ key: string; day: number | null; dateStr: string | null }> = [];
    for (let i = 0; i < leadingEmpty; i++) {
      cells.push({ key: `empty_start_${i}`, day: null, dateStr: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${currentMonth}-${String(d).padStart(2, '0')}`;
      cells.push({ key: dateStr, day: d, dateStr });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ key: `empty_end_${cells.length}`, day: null, dateStr: null });
    }
    return cells;
  }, [currentMonth]);

  const todayStr = dayjs().format('YYYY-MM-DD');
  const thisMonthStr = dayjs().format('YYYY-MM');

  return (
    <View style={styles.sectionContainer}>
      <View style={styles.cardShadow}>
        <View style={styles.cardInner}>
          {/* Folder Tab */}
          <View style={styles.folderTab}>
            <Ionicons name="calendar-outline" size={12} color="#000000" />
            <Text style={styles.folderTabText}>LỊCH THU CHI THÁNG</Text>
          </View>

          <View style={styles.cardBody}>
            {/* Month Navigator */}
            <View style={styles.headerRow}>
              <Pressable
                style={styles.navBtn}
                onPress={() => {
                  hapticLight();
                  setCurrentMonth((prev) =>
                    dayjs(`${prev}-01`).subtract(1, 'month').format('YYYY-MM')
                  );
                }}
              >
                <Ionicons name="chevron-back" size={18} color="#000000" />
              </Pressable>

              <View style={styles.monthCenter}>
                <Text style={styles.monthTitle}>
                  Tháng {dayjs(`${currentMonth}-01`).format('MM/YYYY')}
                </Text>
                {currentMonth !== thisMonthStr && (
                  <Pressable
                    style={styles.todayChip}
                    onPress={() => {
                      hapticLight();
                      setCurrentMonth(thisMonthStr);
                    }}
                  >
                    <Text style={styles.todayChipText}>Hôm nay</Text>
                  </Pressable>
                )}
              </View>

              <Pressable
                style={styles.navBtn}
                onPress={() => {
                  hapticLight();
                  setCurrentMonth((prev) =>
                    dayjs(`${prev}-01`).add(1, 'month').format('YYYY-MM')
                  );
                }}
              >
                <Ionicons name="chevron-forward" size={18} color="#000000" />
              </Pressable>
            </View>

            {/* Monthly Totals Strip */}
            <View style={styles.totalsStrip}>
              <View style={styles.totalItem}>
                <Text style={styles.totalLabel}>Tổng thu</Text>
                <Text style={[styles.totalVal, { color: '#15803D' }]} numberOfLines={1} adjustsFontSizeToFit>
                  {isBalanceHidden ? '••••••' : `+${formatVND(monthSummary.income)}`}
                </Text>
              </View>
              <View style={styles.totalDivider} />
              <View style={styles.totalItem}>
                <Text style={styles.totalLabel}>Tổng chi</Text>
                <Text style={[styles.totalVal, { color: '#E11D48' }]} numberOfLines={1} adjustsFontSizeToFit>
                  {isBalanceHidden ? '••••••' : `-${formatVND(monthSummary.expense)}`}
                </Text>
              </View>
            </View>

            {/* Weekday Header */}
            <View style={styles.weekRow}>
              {WEEKDAYS.map((wd) => (
                <View key={wd} style={styles.weekCell}>
                  <Text style={styles.weekText}>{wd}</Text>
                </View>
              ))}
            </View>

            {/* Calendar Grid */}
            <View style={styles.grid}>
              {calendarCells.map((cell) => {
                if (!cell.day || !cell.dateStr) {
                  return <View key={cell.key} style={styles.dayCellEmpty} />;
                }

                const stats = dailyTotals[cell.dateStr];
                const income = stats?.income || 0;
                const expense = stats?.expense || 0;
                const isToday = cell.dateStr === todayStr;

                return (
                  <Pressable
                    key={cell.key}
                    style={[
                      styles.dayCell,
                      isToday && styles.dayCellToday,
                    ]}
                    onPress={() => {
                      hapticLight();
                      onSelectDate(cell.dateStr!);
                    }}
                  >
                    <View
                      style={[
                        styles.dayNumBadge,
                        isToday && styles.dayNumBadgeToday,
                      ]}
                    >
                      <Text
                        style={[
                          styles.dayNumText,
                          isToday && styles.dayNumTextToday,
                        ]}
                      >
                        {cell.day}
                      </Text>
                    </View>

                    <View style={styles.amountsWrap}>
                      {income > 0 && (
                        <Text
                          style={styles.incomeText}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.75}
                        >
                          {isBalanceHidden
                            ? '••'
                            : formatCompactVND(income).replace(/\s+/g, '')}
                        </Text>
                      )}
                      {expense > 0 && (
                        <Text
                          style={styles.expenseText}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.75}
                        >
                          {isBalanceHidden
                            ? '••'
                            : formatCompactVND(expense).replace(/\s+/g, '')}
                        </Text>
                      )}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  sectionContainer: {
    paddingHorizontal: 8,
    marginTop: 14,
  },
  cardShadow: {
    backgroundColor: '#000000',
    borderRadius: 18,
    marginRight: 3,
    marginBottom: 4,
  },
  cardInner: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 2,
    borderColor: '#000000',
    transform: [{ translateX: -3 }, { translateY: -3 }],
    overflow: 'hidden',
  },
  folderTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: THEME.popYellow,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderBottomWidth: 2,
    borderBottomColor: '#000000',
  },
  folderTabText: {
    fontSize: 11,
    fontWeight: '900',
    color: '#000000',
    letterSpacing: 0.4,
  },
  cardBody: {
    paddingHorizontal: 6,
    paddingVertical: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  navBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#F3F4F6',
    borderWidth: 1.5,
    borderColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  monthTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: '#000000',
  },
  todayChip: {
    backgroundColor: '#DCFCE7',
    borderWidth: 1.5,
    borderColor: '#000000',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  todayChipText: {
    fontSize: 10,
    fontWeight: '900',
    color: '#047857',
  },
  totalsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 10,
    marginBottom: 10,
  },
  totalItem: {
    flex: 1,
    alignItems: 'center',
  },
  totalLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#6B7280',
  },
  totalVal: {
    fontSize: 13,
    fontWeight: '900',
    marginTop: 2,
  },
  totalDivider: {
    width: 1,
    height: 24,
    backgroundColor: '#E5E7EB',
  },
  weekRow: {
    flexDirection: 'row',
    marginBottom: 4,
  },
  weekCell: {
    width: '14.2857%',
    alignItems: 'center',
    paddingVertical: 4,
  },
  weekText: {
    fontSize: 11,
    fontWeight: '900',
    color: '#6B7280',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCellEmpty: {
    width: '14.2857%',
    height: 54,
    padding: 2,
  },
  dayCell: {
    width: '14.2857%',
    height: 52,
    paddingHorizontal: 1,
    paddingVertical: 3,
    borderWidth: 0.75,
    borderColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
  },
  dayCellToday: {
    backgroundColor: '#FEF9C3',
    borderColor: '#000000',
    borderWidth: 1.5,
    borderRadius: 8,
  },
  dayNumBadge: {
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 5,
  },
  dayNumBadgeToday: {
    backgroundColor: '#000000',
  },
  dayNumText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#111827',
  },
  dayNumTextToday: {
    color: '#FDE047',
  },
  amountsWrap: {
    width: '100%',
    alignItems: 'center',
    gap: 1,
  },
  incomeText: {
    fontSize: 8.5,
    fontWeight: '900',
    color: '#15803D',
  },
  expenseText: {
    fontSize: 8.5,
    fontWeight: '900',
    color: '#E11D48',
  },
});
