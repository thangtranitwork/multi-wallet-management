import React from 'react';
import { View, Text, StyleSheet, ActivityIndicator, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MultiMonthComparisonResult } from '../../database/queries';
import { formatCompactVND, formatVND } from '../../constants';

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
  if (loadingComparison) {
    return (
      <View style={styles.loadingBox}>
        <ActivityIndicator size="large" color="#000000" />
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

  const { items, totalIncome, totalExpense, avgExpense, maxAmount } = multiMonthData;
  const chartHeight = 150;

  return (
    <>
      {/* 1. Multi-Month Grouped Bar Chart */}
      <View style={styles.cardShadow}>
        <View style={styles.cardInner}>
          <View style={[styles.folderTab, { backgroundColor: '#6366F1' }]}>
            <Text style={styles.folderTabText}>BIỂU ĐỒ THU CHI THEO THÁNG</Text>
          </View>

          <View style={styles.cardBody}>
            {isUsingDefaultCurrentMonth && (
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
