import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useSQLiteContext } from 'expo-sqlite';
import dayjs from 'dayjs';
import { useWallet } from '../context/WalletContext';
import { THEME } from '../constants';
import * as queries from '../database/queries';
import {
  RangeAnalytics,
  AdvancedAnalyticsMetrics,
  DailyAssetPoint,
  MultiMonthComparisonResult,
  PeriodComparisonSummary,
} from '../database/queries';
import { hapticLight } from '../utils/haptics';
import { useCustomAlert } from '../components/CustomAlertModal';
import { AnalyticsOverviewTab } from '../components/analytics/AnalyticsOverviewTab';
import { AnalyticsComparisonTab } from '../components/analytics/AnalyticsComparisonTab';

type TimeRangeKey = 'week' | 'month' | 'last_month' | 'year' | 'all';
type AnalyticsTab = 'overview' | 'comparison';

interface TimeRangeOption {
  key: TimeRangeKey;
  label: string;
}

const TIME_RANGES: TimeRangeOption[] = [
  { key: 'week', label: 'Tuần này' },
  { key: 'month', label: 'Tháng này' },
  { key: 'last_month', label: 'Tháng trước' },
  { key: 'year', label: 'Năm nay' },
  { key: 'all', label: 'Tất cả' },
];

export const AnalyticsScreen: React.FC<{ navigation?: any }> = ({ navigation }) => {
  const db = useSQLiteContext();
  const {
    wallets,
    transactions,
    summary,
    isBalanceHidden,
    toggleHideBalance,
  } = useWallet();
  const { AlertModalComponent } = useCustomAlert(true);

  const [activeTab, setActiveTab] = useState<AnalyticsTab>('overview');
  const [selectedRange, setSelectedRange] = useState<TimeRangeKey>('month');
  const [isFullMonth, setIsFullMonth] = useState<boolean>(false);
  const [rangeData, setRangeData] = useState<RangeAnalytics | null>(null);
  const [advancedData, setAdvancedData] = useState<AdvancedAnalyticsMetrics | null>(null);
  const [periodComparison, setPeriodComparison] = useState<PeriodComparisonSummary | null>(null);
  const [assetTrajectory, setAssetTrajectory] = useState<DailyAssetPoint[]>([]);
  const [loadingRange, setLoadingRange] = useState<boolean>(true);

  // Multi-month comparison states (mặc định chưa chọn -> hiển thị tháng hiện tại)
  const [comparisonYear, setComparisonYear] = useState<number>(dayjs().year());
  const [selectedMonths, setSelectedMonths] = useState<string[]>([]);
  const [multiMonthData, setMultiMonthData] = useState<MultiMonthComparisonResult | null>(null);
  const [loadingComparison, setLoadingComparison] = useState<boolean>(false);

  // Tính khoảng ngày dựa trên filter
  const getDateBounds = useCallback(
    (key: TimeRangeKey): { start: string | null; end: string | null; daysCount: number } => {
      const now = dayjs();
      switch (key) {
        case 'week': {
          const start = now.startOf('week');
          const end = now.endOf('week');
          return {
            start: start.toISOString(),
            end: end.toISOString(),
            daysCount: Math.max(1, now.diff(start, 'day') + 1),
          };
        }
        case 'month': {
          const start = now.startOf('month');
          const end = now.endOf('month');
          return {
            start: start.toISOString(),
            end: end.toISOString(),
            daysCount: Math.max(1, now.date()),
          };
        }
        case 'last_month': {
          const lastM = now.subtract(1, 'month');
          const start = lastM.startOf('month');
          const end = lastM.endOf('month');
          return {
            start: start.toISOString(),
            end: end.toISOString(),
            daysCount: start.daysInMonth(),
          };
        }
        case 'year': {
          const start = now.startOf('year');
          const end = now.endOf('year');
          return {
            start: start.toISOString(),
            end: end.toISOString(),
            daysCount: Math.max(1, now.diff(start, 'day') + 1),
          };
        }
        case 'all':
        default:
          return { start: null, end: null, daysCount: 30 };
      }
    },
    []
  );

  const fetchAnalytics = useCallback(async () => {
    if (!db) return;
    try {
      setLoadingRange(true);
      const { start, end } = getDateBounds(selectedRange);
      const data = await queries.getAnalyticsByRange(db, start, end);
      const advanced = await queries.getAdvancedAnalyticsMetrics(
        db,
        start,
        end,
        selectedRange === 'month' ? isFullMonth : false
      );
      const trajectory = await queries.getDailyAssetTrajectory(db, summary?.totalAssets || 0, start, end);

      // Tính so sánh với kỳ trước đến cùng ngày (MTD / WTD / YTD)
      let comparison: PeriodComparisonSummary | null = null;
      const now = dayjs();
      if (selectedRange === 'week') {
        const curStart = now.startOf('week');
        const curEnd = now.endOf('day');
        const prevStart = curStart.subtract(1, 'week');
        const prevEnd = now.subtract(1, 'week').endOf('day');
        comparison = await queries.getPeriodComparisonSummary(
          db,
          curStart.toISOString(),
          curEnd.toISOString(),
          prevStart.toISOString(),
          prevEnd.toISOString(),
          `cùng kỳ tuần trước (${prevStart.format('DD/MM')}–${prevEnd.format('DD/MM')})`
        );
      } else if (selectedRange === 'month') {
        const curStart = now.startOf('month');
        const curEnd = now.endOf('day');
        const prevMonth = now.subtract(1, 'month');
        const cutoffDay = Math.min(now.date(), prevMonth.daysInMonth());
        const prevStart = prevMonth.startOf('month');
        const prevEnd = prevMonth.date(cutoffDay).endOf('day');
        comparison = await queries.getPeriodComparisonSummary(
          db,
          curStart.toISOString(),
          curEnd.toISOString(),
          prevStart.toISOString(),
          prevEnd.toISOString(),
          `ngày 1–${cutoffDay}/${prevMonth.format('MM')} (tháng trước)`
        );
      } else if (selectedRange === 'last_month') {
        const lastM = now.subtract(1, 'month');
        const twoMonthsAgo = now.subtract(2, 'month');
        comparison = await queries.getPeriodComparisonSummary(
          db,
          lastM.startOf('month').toISOString(),
          lastM.endOf('month').toISOString(),
          twoMonthsAgo.startOf('month').toISOString(),
          twoMonthsAgo.endOf('month').toISOString(),
          `tháng ${twoMonthsAgo.format('MM/YYYY')}`
        );
      } else if (selectedRange === 'year') {
        const curStart = now.startOf('year');
        const curEnd = now.endOf('day');
        const prevStart = curStart.subtract(1, 'year');
        const prevEnd = now.subtract(1, 'year').endOf('day');
        comparison = await queries.getPeriodComparisonSummary(
          db,
          curStart.toISOString(),
          curEnd.toISOString(),
          prevStart.toISOString(),
          prevEnd.toISOString(),
          `cùng kỳ năm ${prevStart.year()}`
        );
      }

      setRangeData(data);
      setAdvancedData(advanced);
      setPeriodComparison(comparison);
      setAssetTrajectory(trajectory);
    } catch (err) {
      console.warn('Lỗi tải dữ liệu phân tích:', err);
    } finally {
      setLoadingRange(false);
    }
  }, [db, selectedRange, isFullMonth, getDateBounds, summary?.totalAssets, transactions]);

  const fetchComparison = useCallback(async () => {
    try {
      setLoadingComparison(true);
      const effectiveMonths =
        selectedMonths.length > 0
          ? selectedMonths
          : [dayjs().format('YYYY-MM')];
      const result = await queries.getMultiMonthComparison(db, effectiveMonths);
      setMultiMonthData(result);
    } catch (err) {
      console.warn('Lỗi tải dữ liệu so sánh nhiều tháng:', err);
    } finally {
      setLoadingComparison(false);
    }
  }, [db, selectedMonths, transactions]);

  const toggleComparisonMonth = (ym: string) => {
    hapticLight();
    setSelectedMonths((prev) =>
      prev.includes(ym) ? prev.filter((m) => m !== ym) : [...prev, ym]
    );
  };

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  useEffect(() => {
    if (activeTab === 'comparison') {
      fetchComparison();
    }
  }, [activeTab, fetchComparison]);

  const { daysCount } = getDateBounds(selectedRange);

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          {navigation?.canGoBack() && (
            <Pressable
              style={styles.backBtn}
              onPress={() => {
                hapticLight();
                navigation.goBack();
              }}
            >
              <Ionicons name="chevron-back" size={24} color="#000000" />
            </Pressable>
          )}
          <View>
            <Text style={styles.screenTitle}>Báo Cáo & Phân Tích</Text>
          </View>
        </View>

        <Pressable
          style={styles.shareBtnShadow}
          onPress={() => {
            hapticLight();
            toggleHideBalance();
          }}
        >
          <View
            style={[
              styles.shareBtnInner,
              isBalanceHidden && { backgroundColor: THEME.popYellow },
            ]}
          >
            <Ionicons
              name={isBalanceHidden ? 'eye-off-outline' : 'eye-outline'}
              size={16}
              color="#000000"
            />
            <Text style={styles.shareBtnText}>
              {isBalanceHidden ? 'Hiện số' : 'Ẩn số'}
            </Text>
          </View>
        </Pressable>
      </View>

      {/* Top Segmented Tabs: Tổng quan | So sánh kỳ */}
      <View style={styles.topTabsContainer}>
        <Pressable
          style={[
            styles.topTabBtn,
            activeTab === 'overview' && styles.topTabBtnActive,
          ]}
          onPress={() => {
            hapticLight();
            setActiveTab('overview');
          }}
        >
          <Ionicons
            name="pie-chart-outline"
            size={15}
            color={activeTab === 'overview' ? '#000000' : '#6B7280'}
          />
          <Text
            style={[
              styles.topTabText,
              activeTab === 'overview' && styles.topTabTextActive,
            ]}
          >
            Tổng quan
          </Text>
        </Pressable>

        <Pressable
          style={[
            styles.topTabBtn,
            activeTab === 'comparison' && styles.topTabBtnActive,
          ]}
          onPress={() => {
            hapticLight();
            setActiveTab('comparison');
          }}
        >
          <Ionicons
            name="git-compare-outline"
            size={15}
            color={activeTab === 'comparison' ? '#000000' : '#6B7280'}
          />
          <Text
            style={[
              styles.topTabText,
              activeTab === 'comparison' && styles.topTabTextActive,
            ]}
          >
            So sánh kỳ
          </Text>
        </Pressable>
      </View>

      {/* Filter Bar */}
      {activeTab === 'overview' ? (
        <View style={styles.filterBar}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.overviewFilterContent}
          >
            {TIME_RANGES.map(item => {
              const isSelected = selectedRange === item.key;
              return (
                <Pressable
                  key={item.key}
                  style={[
                    styles.filterChipShadow,
                    isSelected && styles.filterChipShadowActive,
                  ]}
                  onPress={() => {
                    hapticLight();
                    setSelectedRange(item.key);
                  }}
                >
                  <View
                    style={[
                      styles.overviewFilterChipInner,
                      isSelected && styles.filterChipInnerActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.overviewFilterChipText,
                        isSelected && styles.filterChipTextActive,
                      ]}
                    >
                      {item.label}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : (
        <View style={styles.filterBar}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterContent}
          >
            <View style={styles.yearSwitchBox}>
              <Pressable
                style={styles.yearStepBtn}
                onPress={() => {
                  hapticLight();
                  setComparisonYear((y) => y - 1);
                }}
              >
                <Ionicons name="chevron-back" size={14} color="#000000" />
              </Pressable>
              <Text style={styles.yearSwitchText}>{comparisonYear}</Text>
              <Pressable
                style={styles.yearStepBtn}
                onPress={() => {
                  hapticLight();
                  setComparisonYear((y) => y + 1);
                }}
              >
                <Ionicons name="chevron-forward" size={14} color="#000000" />
              </Pressable>
            </View>

            {Array.from({ length: 12 }, (_, idx) => {
              const monthNum = idx + 1;
              const ym = `${comparisonYear}-${String(monthNum).padStart(2, '0')}`;
              const isSelected = selectedMonths.includes(ym);
              return (
                <Pressable
                  key={ym}
                  style={[
                    styles.filterChipShadow,
                    isSelected && styles.filterChipShadowActive,
                  ]}
                  onPress={() => toggleComparisonMonth(ym)}
                >
                  <View
                    style={[
                      styles.filterChipInner,
                      isSelected && styles.filterChipInnerActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterChipText,
                        isSelected && styles.filterChipTextActive,
                      ]}
                    >
                      Tháng {monthNum}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      )}

      {/* Main Content Area */}
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {activeTab === 'comparison' ? (
          <AnalyticsComparisonTab
            multiMonthData={multiMonthData}
            loadingComparison={loadingComparison}
            isUsingDefaultCurrentMonth={selectedMonths.length === 0}
            isBalanceHidden={isBalanceHidden}
          />
        ) : (
          <AnalyticsOverviewTab
            rangeData={rangeData}
            advancedData={advancedData}
            periodComparison={periodComparison}
            assetTrajectory={assetTrajectory}
            loadingRange={loadingRange}
            selectedRange={selectedRange}
            daysCount={daysCount}
            wallets={wallets}
            totalAssets={summary?.totalAssets || 0}
            isBalanceHidden={isBalanceHidden}
            isFullMonth={isFullMonth}
            onToggleFullMonth={() => setIsFullMonth(prev => !prev)}
          />
        )}

        <View style={{ height: 60 }} />
      </ScrollView>
      {AlertModalComponent}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#FAF8F5',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
    borderBottomWidth: 2,
    borderBottomColor: '#000000',
    backgroundColor: '#FFFFFF',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  backBtn: {
    padding: 4,
    marginRight: 2,
  },
  screenTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: '#000000',
    letterSpacing: -0.5,
  },
  shareBtnShadow: {
    backgroundColor: '#000000',
    borderRadius: 10,
  },
  shareBtnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#000000',
    transform: [{ translateX: -2 }, { translateY: -2 }],
  },
  shareBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#000000',
  },
  topTabsContainer: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 8,
    gap: 8,
    borderBottomWidth: 1.5,
    borderBottomColor: '#E5E7EB',
  },
  topTabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  topTabBtnActive: {
    backgroundColor: '#FAF8F5',
    borderColor: '#000000',
  },
  topTabText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#6B7280',
  },
  topTabTextActive: {
    color: '#000000',
    fontWeight: '900',
  },
  filterBar: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 2,
    borderBottomColor: '#000000',
    paddingVertical: 10,
  },
  filterContent: {
    paddingHorizontal: 16,
    paddingTop: 3,
    paddingBottom: 2,
    gap: 10,
    alignItems: 'center',
  },
  overviewFilterContent: {
    paddingHorizontal: 14,
    paddingTop: 3,
    paddingBottom: 2,
    gap: 6,
    flexGrow: 1,
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  overviewFilterChipInner: {
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#000000',
    transform: [{ translateX: -2 }, { translateY: -2 }],
  },
  overviewFilterChipText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#000000',
  },
  filterChipShadow: {
    backgroundColor: '#000000',
    borderRadius: 10,
  },
  filterChipShadowActive: {
    backgroundColor: '#000000',
  },
  filterChipInner: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#000000',
    transform: [{ translateX: -2 }, { translateY: -2 }],
  },
  filterChipInnerActive: {
    backgroundColor: THEME.popYellow,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#000000',
  },
  filterChipTextActive: {
    fontWeight: '900',
  },
  container: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
  },
  yearSwitchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#000000',
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 4,
    gap: 6,
  },
  yearStepBtn: {
    width: 22,
    height: 22,
    borderRadius: 6,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  yearSwitchText: {
    fontSize: 12,
    fontWeight: '900',
    color: '#000000',
  },
});
