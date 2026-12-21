import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MultiMonthComparisonResult } from '../../database/queries';
import { formatCompactVND, formatVND } from '../../constants';
import { hapticLight } from '../../utils/haptics';

interface AnalyticsComparisonTabProps {
  multiMonthData: MultiMonthComparisonResult | null;
  loadingComparison: boolean;
  isUsingDefaultCurrentMonth?: boolean;
  isBalanceHidden?: boolean;
}

export const AnalyticsComparisonTab: React.FC<AnalyticsComparisonTabProps> = ({
  multiMonthData,
  loadingComparison,
  isUsingDefaultCurrentMonth = false,
  isBalanceHidden = false,
}) => {
  const [chartMode, setChartMode] = useState<'monthly' | 'daily'>('monthly');

  if (loadingComparison) {
    return (
      <View style={styles.loadingBox}>
        <Text style={styles.loadingText}>Đang tổng hợp dữ liệu các tháng...</Text>
      </View>
    );
  }

  if (!multiMonthData || multiMonthData.items.length === 0) {
    return (
      <View style={styles.noDataBox}>
        <Ionicons name="bar-chart-outline" size={32} color="#9CA3AF" />
        <Text style={styles.noDataText}>Chưa có dữ liệu cho các tháng đã chọn</Text>
      </View>
    );
  }

  const {
    items,
    dailyItems = [],
    totalIncome,
    totalExpense,
    avgExpense,
    maxAmount,
    maxDailyAmount = 1,
  } = multiMonthData;
  const chartHeight = 150;

  return (
    <>
      {/* 1. Multi-Month / Daily Grouped Bar Chart */}
      <View style={styles.cardShadow}>
        <View style={styles.cardInner}>
          <View style={styles.folderTabRow}>
            <Text style={styles.folderTabText}>
              {chartMode === 'monthly'
                ? 'BIỂU ĐỒ THU CHI THEO THÁNG'
                : 'BIỂU ĐỒ THU CHI THEO NGÀY'}
            </Text>
            <View style={styles.modeToggleGroup}>
              <Pressable
                style={[
                  styles.modeToggleBtn,
                  chartMode === 'monthly' && styles.modeToggleBtnActive,
                ]}
                onPress={() => {
                  hapticLight();
                  setChartMode('monthly');
                }}
              >
                <Text
                  style={[
                    styles.modeToggleText,
                    chartMode === 'monthly' && styles.modeToggleTextActive,
                  ]}
                >
                  Tháng
                </Text>
              </Pressable>
              <Pressable
                style={[
                  styles.modeToggleBtn,
                  chartMode === 'daily' && styles.modeToggleBtnActive,
                ]}
                onPress={() => {
                  hapticLight();
                  setChartMode('daily');
                }}
              >
                <Text
                  style={[
                    styles.modeToggleText,
                    chartMode === 'daily' && styles.modeToggleTextActive,
                  ]}
                >
                  Ngày
                </Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.cardBody}>
            {isUsingDefaultCurrentMonth && chartMode === 'monthly' && (
              <Text style={styles.hintText}>
                Chọn nhiều tháng ở thanh trên để so sánh cạnh nhau.
              </Text>
            )}

            {/* Legend */}
            <View style={styles.legendRow}>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: '#10B981' }]} />
                <Text style={styles.legendText}>Thu nhập</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: '#EF4444' }]} />
                <Text style={styles.legendText}>Chi tiêu</Text>
              </View>
            </View>

            {/* Bars */}
            {chartMode === 'monthly' ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={[
                  styles.chartScrollContent,
                  items.length <= 4 && { flexGrow: 1, justifyContent: 'space-around' },
                ]}
              >
                {items.map((item) => {
                  const incH =
                    item.income > 0
                      ? Math.max(8, Math.round((item.income / maxAmount) * chartHeight))
                      : 4;
                  const expH =
                    item.expense > 0
                      ? Math.max(8, Math.round((item.expense / maxAmount) * chartHeight))
                      : 4;

                  return (
                    <View key={item.month} style={styles.monthGroup}>
                      <View style={styles.barsPair}>
                        <View style={styles.barCol}>
                          <Text style={styles.barValGreen} numberOfLines={1}>
                            {isBalanceHidden
                              ? '••'
                              : item.income > 0
                              ? formatCompactVND(item.income)
                              : '0'}
                          </Text>
                          <View
                            style={[
                              styles.barRect,
                              {
                                height: incH,
                                backgroundColor: item.income > 0 ? '#10B981' : '#E5E7EB',
                              },
                            ]}
                          />
                        </View>

                        <View style={styles.barCol}>
                          <Text style={styles.barValRed} numberOfLines={1}>
                            {isBalanceHidden
                              ? '••'
                              : item.expense > 0
                              ? formatCompactVND(item.expense)
                              : '0'}
                          </Text>
                          <View
                            style={[
                              styles.barRect,
                              {
                                height: expH,
                                backgroundColor: item.expense > 0 ? '#EF4444' : '#E5E7EB',
                              },
                            ]}
                          />
                        </View>
                      </View>

                      <Text style={styles.monthBarLabel} numberOfLines={1}>
                        {item.label}
                      </Text>
                    </View>
                  );
                })}
              </ScrollView>
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={[
                  styles.chartScrollContent,
                  { gap: 10 },
                  dailyItems.length <= 7 && { flexGrow: 1, justifyContent: 'space-around' },
                ]}
              >
                {dailyItems.map((day) => {
                  const incH =
                    day.income > 0
                      ? Math.max(6, Math.round((day.income / maxDailyAmount) * chartHeight))
                      : 3;
                  const expH =
                    day.expense > 0
                      ? Math.max(6, Math.round((day.expense / maxDailyAmount) * chartHeight))
                      : 3;

                  return (
                    <View key={day.date} style={styles.dayGroup}>
                      <View style={styles.barsPairDaily}>
                        <View style={styles.barColDaily}>
                          {day.income > 0 && (
                            <Text style={styles.barValGreenSmall} numberOfLines={1}>
                              {isBalanceHidden ? '•' : formatCompactVND(day.income)}
                            </Text>
                          )}
                          <View
                            style={[
                              styles.barRectDaily,
                              {
                                height: incH,
                                backgroundColor: day.income > 0 ? '#10B981' : '#E5E7EB',
                              },
                            ]}
                          />
                        </View>

                        <View style={styles.barColDaily}>
                          {day.expense > 0 && (
                            <Text style={styles.barValRedSmall} numberOfLines={1}>
                              {isBalanceHidden ? '•' : formatCompactVND(day.expense)}
                            </Text>
                          )}
                          <View
                            style={[
                              styles.barRectDaily,
                              {
                                height: expH,
                                backgroundColor: day.expense > 0 ? '#EF4444' : '#E5E7EB',
                              },
                            ]}
                          />
                        </View>
                      </View>

                      <Text style={styles.dayBarLabel} numberOfLines={1}>
                        {day.label}
                      </Text>
                    </View>
                  );
                })}
              </ScrollView>
            )}
          </View>
        </View>
      </View>

      {/* 2. Summary KPI */}
      <View style={styles.cardShadow}>
        <View style={styles.cardInner}>
          <View style={[styles.folderTab, { backgroundColor: '#FDE047' }]}>
            <Text style={[styles.folderTabText, { color: '#000000' }]}>
              TỔNG HỢP CÁC THÁNG ĐÃ CHỌN
            </Text>
          </View>

          <View style={styles.cardBody}>
            <View style={styles.summaryStrip}>
              <View style={styles.summaryCol}>
                <Text style={styles.summaryLbl}>Tổng thu</Text>
                <Text style={[styles.summaryVal, { color: '#15803D' }]} numberOfLines={1} adjustsFontSizeToFit>
                  {isBalanceHidden ? '••••••' : formatVND(totalIncome)}
                </Text>
              </View>
              <View style={styles.summaryDivider} />
              <View style={styles.summaryCol}>
                <Text style={styles.summaryLbl}>Tổng chi</Text>
                <Text style={[styles.summaryVal, { color: '#E11D48' }]} numberOfLines={1} adjustsFontSizeToFit>
                  {isBalanceHidden ? '••••••' : formatVND(totalExpense)}
                </Text>
              </View>
              <View style={styles.summaryDivider} />
              <View style={styles.summaryCol}>
                <Text style={styles.summaryLbl}>TB chi/tháng</Text>
                <Text style={styles.summaryVal} numberOfLines={1} adjustsFontSizeToFit>
                  {isBalanceHidden ? '••••••' : formatVND(avgExpense)}
                </Text>
              </View>
            </View>
          </View>
        </View>
      </View>

      {/* 3. Month-by-Month Breakdown */}
      <View style={styles.cardShadow}>
        <View style={styles.cardInner}>
          <View style={[styles.folderTab, { backgroundColor: '#BAE6FD' }]}>
            <Text style={[styles.folderTabText, { color: '#000000' }]}>
              CHI TIẾT TỪNG THÁNG
            </Text>
          </View>

          <View style={styles.cardBody}>
            {items.map((item, idx) => {
              const isSpike =
                item.expense_diff_percent !== null && item.expense_diff_percent > 0;
              const isDrop =
                item.expense_diff_percent !== null && item.expense_diff_percent < 0;

              return (
                <View
                  key={item.month}
                  style={[
                    styles.detailRow,
                    idx === items.length - 1 && { borderBottomWidth: 0, paddingBottom: 0 },
                  ]}
                >
                  <View style={styles.detailHeader}>
                    <Text style={styles.detailMonth}>{item.label}</Text>
                    {item.expense_diff_percent !== null && (
                      <View
                        style={[
                          styles.diffBadge,
                          isSpike && { backgroundColor: '#FEE2E2' },
                          isDrop && { backgroundColor: '#DCFCE7' },
                        ]}
                      >
                        <Text
                          style={[
                            styles.diffBadgeText,
                            isSpike && { color: '#DC2626' },
                            isDrop && { color: '#15803D' },
                          ]}
                        >
                          {isSpike ? '↑ ' : isDrop ? '↓ ' : ''}
                          {item.expense_diff_percent > 0 ? '+' : ''}
                          {item.expense_diff_percent}% chi so với kỳ trước
                          {item.comparison_note ? ` (${item.comparison_note})` : ''}
                        </Text>
                      </View>
                    )}
                  </View>

                  <View style={styles.detailMetrics}>
                    <View style={styles.detailMetricItem}>
                      <Text style={styles.detailMetricLbl}>Thu</Text>
                      <Text style={[styles.detailMetricVal, { color: '#15803D' }]}>
                        {isBalanceHidden ? '••••' : formatVND(item.income)}
                      </Text>
                    </View>
                    <View style={styles.detailMetricItem}>
                      <Text style={styles.detailMetricLbl}>Chi</Text>
                      <Text style={[styles.detailMetricVal, { color: '#E11D48' }]}>
                        {isBalanceHidden ? '••••' : formatVND(item.expense)}
                      </Text>
                    </View>
                    <View style={styles.detailMetricItem}>
                      <Text style={styles.detailMetricLbl}>Ròng</Text>
                      <Text
                        style={[
                          styles.detailMetricVal,
                          { color: item.net >= 0 ? '#15803D' : '#E11D48' },
                        ]}
                      >
                        {isBalanceHidden
                          ? '••••'
                          : `${item.net >= 0 ? '+' : ''}${formatVND(item.net)}`}
                      </Text>
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      </View>

      <View style={{ height: 40 }} />
    </>
  );
};

const styles = StyleSheet.create({
  loadingBox: {
    padding: 40,
    alignItems: 'center',
    gap: 10,
  },
  loadingText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#6B7280',
  },
  noDataBox: {
    padding: 40,
    alignItems: 'center',
    gap: 8,
  },
  noDataText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#6B7280',
  },
  cardShadow: {
    backgroundColor: '#000000',
    borderRadius: 16,
    marginRight: 3,
    marginBottom: 16,
  },
  cardInner: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 2,
    borderColor: '#000000',
    transform: [{ translateX: -3 }, { translateY: -3 }],
    overflow: 'hidden',
  },
  folderTab: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderBottomWidth: 2,
    borderBottomColor: '#000000',
  },
  folderTabRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#6366F1',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderBottomWidth: 2,
    borderBottomColor: '#000000',
    gap: 8,
  },
  modeToggleGroup: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.22)',
    borderRadius: 8,
    padding: 2,
    gap: 2,
  },
  modeToggleBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  modeToggleBtnActive: {
    backgroundColor: '#FFFFFF',
  },
  modeToggleText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#E0E7FF',
  },
  modeToggleTextActive: {
    color: '#000000',
    fontWeight: '900',
  },
  dayGroup: {
    alignItems: 'center',
    minWidth: 42,
  },
  barsPairDaily: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 3,
    height: 175,
  },
  barColDaily: {
    alignItems: 'center',
    justifyContent: 'flex-end',
    width: 18,
  },
  barValGreenSmall: {
    fontSize: 7.5,
    fontWeight: '800',
    color: '#15803D',
    marginBottom: 2,
  },
  barValRedSmall: {
    fontSize: 7.5,
    fontWeight: '800',
    color: '#E11D48',
    marginBottom: 2,
  },
  barRectDaily: {
    width: 14,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#000000',
  },
  dayBarLabel: {
    marginTop: 6,
    fontSize: 9.5,
    fontWeight: '800',
    color: '#111827',
  },
  folderTabText: {
    fontSize: 11,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 0.4,
  },
  cardBody: {
    padding: 14,
  },
  hintText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#6B7280',
    marginBottom: 8,
  },
  legendRow: {
    flexDirection: 'row',
    gap: 16,
    marginBottom: 12,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 3,
    borderWidth: 1,
    borderColor: '#000000',
  },
  legendText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#111827',
  },
  chartScrollContent: {
    alignItems: 'flex-end',
    paddingTop: 12,
    paddingBottom: 4,
    gap: 16,
  },
  monthGroup: {
    alignItems: 'center',
    minWidth: 72,
  },
  barsPair: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
    height: 175,
  },
  barCol: {
    alignItems: 'center',
    justifyContent: 'flex-end',
    width: 30,
  },
  barValGreen: {
    fontSize: 9,
    fontWeight: '900',
    color: '#15803D',
    marginBottom: 3,
  },
  barValRed: {
    fontSize: 9,
    fontWeight: '900',
    color: '#E11D48',
    marginBottom: 3,
  },
  barRect: {
    width: 24,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: '#000000',
  },
  monthBarLabel: {
    marginTop: 8,
    fontSize: 11,
    fontWeight: '900',
    color: '#000000',
  },
  summaryStrip: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  summaryCol: {
    flex: 1,
    alignItems: 'center',
  },
  summaryLbl: {
    fontSize: 11,
    fontWeight: '700',
    color: '#6B7280',
  },
  summaryVal: {
    fontSize: 13,
    fontWeight: '900',
    color: '#000000',
    marginTop: 3,
  },
  summaryDivider: {
    width: 1,
    height: 28,
    backgroundColor: '#E5E7EB',
  },
  detailRow: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  detailMonth: {
    fontSize: 14,
    fontWeight: '900',
    color: '#000000',
  },
  diffBadge: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  diffBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#374151',
  },
  detailMetrics: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  detailMetricItem: {
    flex: 1,
  },
  detailMetricLbl: {
    fontSize: 10,
    fontWeight: '700',
    color: '#6B7280',
  },
  detailMetricVal: {
    fontSize: 12,
    fontWeight: '900',
    marginTop: 2,
  },
});
