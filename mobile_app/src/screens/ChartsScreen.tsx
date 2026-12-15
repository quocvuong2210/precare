import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Linking, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { MainTabParamList } from '../navigation/MainTabs';
import FetalGrowthChart from '../components/FetalGrowthChart';
import ScreenHeader from '../components/ScreenHeader';
import { useAppSettings } from '../context/AppSettingsContext';
import { colors } from '../theme/colors';
import {
  fetchCheckupHistoryFromDB,
  fetchClinicalRuleResults,
  fetchPregnancyProfileFromDB,
  fetchPregnancyTrajectory,
  type CheckupRecordFromDB,
  type ClinicalRuleResult,
  type ClinicalWarningLevel,
  type GrowthMetric,
  type GrowthReferencePoint,
  type PregnancyTrajectory,
} from '../services/api';
import { formatIsoToDmy } from '../utils/date';
import {
  formatGrowthAge,
  formatGrowthValue,
  getClinicalResult,
  GROWTH_CHART_STANDARD,
  getGrowthMeasurements,
  getGrowthPosition,
  getGrowthTimeline,
  getGrowthViewport,
  getSharedReferenceDays,
  getSharedReferenceWindow,
  getGrowthMeasurementLevel,
  getGrowthReviewLevel,
  getVerifiedTrajectoryDetails,
  indexGrowthReference,
} from '../utils/fetalGrowth';

const METRICS = [
  { id: 'efw', unit: 'g', vi: 'Cân nặng ước tính (EFW)', en: 'Estimated fetal weight (EFW)', short: { vi: 'Cân nặng', en: 'Weight' } },
  { id: 'bpd', unit: 'mm', vi: 'Đường kính lưỡng đỉnh (BPD)', en: 'Biparietal diameter (BPD)', short: { vi: 'Ngang đầu', en: 'Head width' } },
  { id: 'hc', unit: 'mm', vi: 'Chu vi vòng đầu (HC)', en: 'Head circumference (HC)', short: { vi: 'Vòng đầu', en: 'Head size' } },
  { id: 'ac', unit: 'mm', vi: 'Chu vi vòng bụng (AC)', en: 'Abdominal circumference (AC)', short: { vi: 'Vòng bụng', en: 'Belly size' } },
  { id: 'fl', unit: 'mm', vi: 'Chiều dài xương đùi (FL)', en: 'Femur length (FL)', short: { vi: 'Xương đùi', en: 'Thigh bone' } },
] as const;

type ChartData =
  | { status: 'loading' | 'error' | 'no-profile' }
  | { status: 'ready'; profileId: string; checkups: CheckupRecordFromDB[]; currentGaDays?: number };

type RemoteData<T> =
  | { status: 'loading' | 'error' }
  | { status: 'ready'; value: T };

type ReferenceData = RemoteData<{
  references: ReadonlyMap<number, GrowthReferencePoint>;
  trajectory: PregnancyTrajectory | null;
}>;
const EMPTY_CLINICAL_RESULTS: readonly ClinicalRuleResult[] = [];

const WHO_TABLES_URL = 'https://doi.org/10.1371/journal.pmed.1002220';

const REFERENCES = [
  { title: 'ISUOG (2019)', vi: 'Hướng dẫn đọc sinh trắc và tăng trưởng theo tuổi thai', en: 'Guidance on fetal biometry and growth', url: 'https://doi.org/10.1002/uog.20272' },
  { title: 'INTERGROWTH-21st (2014)', vi: 'Kích thước thai theo các lần siêu âm', en: 'Fetal size from serial ultrasound measurements', url: 'https://pubmed.ncbi.nlm.nih.gov/25209488/' },
  { title: 'INTERGROWTH-21st (2017)', vi: 'Tham chiếu cân nặng ước tính của thai', en: 'Estimated fetal weight standards', url: 'https://doi.org/10.1002/uog.17347' },
  { title: 'Hadlock (1984)', vi: 'Ước tính cân nặng thai bằng siêu âm', en: 'Ultrasound estimation of fetal weight', url: 'https://pubmed.ncbi.nlm.nih.gov/6691115/' },
  { title: 'Hadlock (1991)', vi: 'Tham chiếu cân nặng theo tuổi thai', en: 'Fetal weight reference by gestational age', url: 'https://pubmed.ncbi.nlm.nih.gov/1887021/' },
  { title: 'Cole và Green (1992)', vi: 'Phương pháp LMS để tính đường phân vị', en: 'The LMS method for centile curves', url: 'https://pubmed.ncbi.nlm.nih.gov/1518992/' },
  { title: 'NIST', vi: 'Mốc z của phân phối chuẩn cho P5 và P95', en: 'Standard normal z-scores for P5 and P95', url: 'https://www.itl.nist.gov/div898/handbook/eda/section3/eda3671.htm' },
] as const;

const METRIC_GUIDE: Record<GrowthMetric, {
  vi: { cardTitle: string; summary: string; chartHint: string; modalTitle: string; whatTitle: string; whatBody: string };
  en: { cardTitle: string; summary: string; chartHint: string; modalTitle: string; whatTitle: string; whatBody: string };
}> = {
  efw: {
    vi: {
      cardTitle: 'Cân nặng ước tính của bé',
      summary: 'Cân nặng ước tính là cân nặng của bé được ước tính từ các số đo siêu âm.',
      chartHint: 'Biểu đồ giúp mẹ theo dõi sự thay đổi của cân nặng ước tính qua các lần siêu âm.',
      modalTitle: 'Hiểu về cân nặng của bé (EFW)',
      whatTitle: '1. Cân nặng ước tính là gì?',
      whatBody: 'Là cân nặng phỏng đoán của em bé qua hình ảnh siêu âm (không phải đặt bé lên cân thật đâu mẹ nhé!). Bác sĩ đo vòng đầu, vòng bụng, xương đùi của bé rồi tính ra xem con nặng khoảng bao nhiêu.',
    },
    en: {
      cardTitle: 'Estimated fetal weight',
      summary: 'Estimated fetal weight is calculated from your baby’s ultrasound measurements.',
      chartHint: 'This chart helps you follow changes in estimated weight across ultrasound scans.',
      modalTitle: 'Understanding baby’s weight (EFW)',
      whatTitle: '1. What is estimated fetal weight?',
      whatBody: 'It is an estimate of your baby’s weight from ultrasound images. Your doctor measures head size, belly size, and thigh bone length to calculate how much your baby likely weighs.',
    },
  },
  bpd: {
    vi: {
      cardTitle: 'Đường kính lưỡng đỉnh (BPD)',
      summary: 'Đường kính lưỡng đỉnh là số đo bề ngang đầu của bé từ thái dương bên này sang bên kia.',
      chartHint: 'Biểu đồ giúp mẹ theo dõi tốc độ phát triển bề ngang đầu bé qua từng lần siêu âm.',
      modalTitle: 'Hiểu về đường kính ngang đầu (BPD)',
      whatTitle: '1. Đường kính lưỡng đỉnh là gì?',
      whatBody: 'Là khoảng cách ngang giữa hai bên thái dương của đầu em bé trên ảnh siêu âm. Đây là một trong những số đo cơ bản giúp bác sĩ theo dõi sự phát triển khung đầu của bé.',
    },
    en: {
      cardTitle: 'Biparietal diameter (BPD)',
      summary: 'Biparietal diameter measures the width of your baby’s head across the temples.',
      chartHint: 'This chart helps you follow how your baby’s head width grows across scans.',
      modalTitle: 'Understanding head width (BPD)',
      whatTitle: '1. What is biparietal diameter?',
      whatBody: 'It measures the side-to-side width of your baby’s head on ultrasound. Doctors use it along with other measurements to track steady fetal growth.',
    },
  },
  hc: {
    vi: {
      cardTitle: 'Chu vi vòng đầu (HC)',
      summary: 'Chu vi vòng đầu đo tổng kích thước xung quanh đầu bé ở mặt cắt chuẩn trên siêu âm.',
      chartHint: 'Biểu đồ giúp mẹ theo dõi chu vi vòng đầu của bé qua các lần siêu âm.',
      modalTitle: 'Hiểu về chu vi vòng đầu (HC)',
      whatTitle: '1. Chu vi vòng đầu là gì?',
      whatBody: 'Là số đo vòng quanh phần rộng nhất của đầu em bé trên siêu âm. Chỉ số này giúp bác sĩ đánh giá sự phát triển đều đặn của đầu và não bộ thai nhi theo từng tuần.',
    },
    en: {
      cardTitle: 'Head circumference (HC)',
      summary: 'Head circumference measures the total distance around your baby’s head on ultrasound.',
      chartHint: 'This chart helps you track your baby’s head circumference across scans.',
      modalTitle: 'Understanding head circumference (HC)',
      whatTitle: '1. What is head circumference?',
      whatBody: 'It measures the full loop around the widest part of your baby’s head on ultrasound, helping doctors check steady weekly head growth.',
    },
  },
  ac: {
    vi: {
      cardTitle: 'Chu vi vòng bụng (AC)',
      summary: 'Chu vi vòng bụng phản ánh dự trữ dinh dưỡng và sự tăng trưởng cân nặng của bé.',
      chartHint: 'Biểu đồ giúp mẹ theo dõi chu vi vòng bụng của bé qua các lần siêu âm.',
      modalTitle: 'Hiểu về chu vi vòng bụng (AC)',
      whatTitle: '1. Chu vi vòng bụng là gì?',
      whatBody: 'Là số đo vòng quanh bụng em bé trên hình ảnh siêu âm. Đây là chỉ số rất nhạy giúp bác sĩ biết bé có đang nhận đủ dinh dưỡng và tăng cân đều hay không.',
    },
    en: {
      cardTitle: 'Abdominal circumference (AC)',
      summary: 'Abdominal circumference reflects your baby’s nutritional reserves and weight growth.',
      chartHint: 'This chart helps you follow your baby’s abdominal circumference across scans.',
      modalTitle: 'Understanding belly size (AC)',
      whatTitle: '1. What is abdominal circumference?',
      whatBody: 'It measures around your baby’s belly on ultrasound. This is a key indicator showing whether your baby is getting good nutrition and growing steadily.',
    },
  },
  fl: {
    vi: {
      cardTitle: 'Chiều dài xương đùi (FL)',
      summary: 'Chiều dài xương đùi đo xương dài nhất của bé, phản ánh sự phát triển chiều dài cơ thể.',
      chartHint: 'Biểu đồ giúp mẹ theo dõi sự dài ra của xương đùi bé qua các lần siêu âm.',
      modalTitle: 'Hiểu về chiều dài xương đùi (FL)',
      whatTitle: '1. Chiều dài xương đùi là gì?',
      whatBody: 'Là số đo chiều dài phần thân xương đùi của em bé trên siêu âm. Chỉ số này giúp bác sĩ theo dõi sự phát triển hệ xương và chiều dài của bé theo tuổi thai.',
    },
    en: {
      cardTitle: 'Femur length (FL)',
      summary: 'Femur length measures your baby’s thigh bone, reflecting longitudinal skeletal growth.',
      chartHint: 'This chart helps you follow your baby’s femur length growth across scans.',
      modalTitle: 'Understanding femur length (FL)',
      whatTitle: '1. What is femur length?',
      whatBody: 'It measures the length of your baby’s thigh bone on ultrasound, helping your care team follow bone growth over the weeks.',
    },
  },
};

export default function ChartsScreen({ navigation }: BottomTabScreenProps<MainTabParamList, 'Charts'>) {
  const { preferences, theme, fontStyle } = useAppSettings();
  const insets = useSafeAreaInsets();
  const language = preferences.language;
  const isEn = language === 'en';
  const [data, setData] = useState<ChartData>({ status: 'loading' });
  const [refreshKey, setRefreshKey] = useState(0);
  const [clinical, setClinical] = useState<RemoteData<ClinicalRuleResult[]>>({ status: 'loading' });
  const [references, setReferences] = useState<Partial<Record<GrowthMetric, ReferenceData>>>({});
  const [metricId, setMetricId] = useState<GrowthMetric | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [showInfo, setShowInfo] = useState(false);
  const [showSources, setShowSources] = useState(false);
  const [sourceLinkError, setSourceLinkError] = useState(false);

  const openGuide = () => {
    setSourceLinkError(false);
    setShowSources(false);
    setShowInfo(true);
  };

  const openSource = (url: string) => {
    setSourceLinkError(false);
    void Linking.openURL(url).catch(() => setSourceLinkError(true));
  };

  useFocusEffect(useCallback(() => {
    let active = true;
    setData({ status: 'loading' });
    setClinical({ status: 'loading' });
    setReferences({});
    const load = async () => {
      try {
        const profile = await fetchPregnancyProfileFromDB(undefined, { throwOnError: true });
        if (!active) return;
        if (!profile?.id) {
          setData({ status: 'no-profile' });
          return;
        }

        const profileId = String(profile.id);
        const currentGaDays: unknown = profile.current_gestational_age?.days;
        void fetchClinicalRuleResults(profileId).then(
          (results) => {
            if (active) {
              setClinical({ status: 'ready', value: results.filter((result) => result?.pregnancy_profile_id === profileId) });
            }
          },
          () => { if (active) setClinical({ status: 'error' }); },
        );
        const checkups = await fetchCheckupHistoryFromDB(profileId);
        if (active) {
          setData({
            status: 'ready',
            profileId,
            checkups: checkups.filter((visit) => visit.pregnancy_profile_id === profileId),
            currentGaDays: typeof currentGaDays === 'number' ? currentGaDays : undefined,
          });
        }
      } catch {
        if (active) setData({ status: 'error' });
      }
    };
    void load();
    return () => { active = false; };
  }, [refreshKey]));

  const { series, visits } = useMemo(() => {
    const checkups = data.status === 'ready' ? data.checkups : [];
    const series = METRICS.map((metric) => ({ metric, points: getGrowthMeasurements(checkups, metric.id) }));
    const plottedCheckups = new Set(series.flatMap(({ points }) => points.map(({ id }) => id)));
    const visits = checkups
      .filter(({ id }) => plottedCheckups.has(id))
      .sort((a, b) => a.checkup_date.localeCompare(b.checkup_date) || a.created_at.localeCompare(b.created_at))
      .map((visit) => ({ id: visit.id, date: visit.checkup_date, gaDays: visit.gestational_age.days }));
    return { series, visits };
  }, [data]);
  const current = series.find(({ metric }) => metric.id === metricId)
    ?? series.find(({ points }) => points.length > 0)
    ?? series[0];
  const { metric, points } = current;
  const selectedIndex = visits.findIndex(({ id }) => id === selectedId);
  const index = selectedIndex >= 0 ? selectedIndex : visits.length - 1;
  const selectedVisit = visits[index];
  const selected = points.find(({ id }) => id === selectedVisit?.id);
  const hasVisits = visits.length > 0;
  const timeline = getGrowthTimeline(data.status === 'ready' ? data.currentGaDays : undefined, visits);
  const throughGaDays = Math.max(timeline.throughGaDays, selectedVisit?.gaDays ?? 0);
  const sharedReferenceDays = useMemo(() => {
    const curves = METRICS.flatMap(({ id }) => {
      const reference = references[id];
      return reference?.status === 'ready' ? [reference.value.references] : [];
    });
    return getSharedReferenceDays(curves.length === METRICS.length ? curves : []);
  }, [references]);
  const referenceWindow = getSharedReferenceWindow(sharedReferenceDays, selectedVisit?.gaDays, throughGaDays);
  const comparison = visits.reduce((window, visit) => ({
    startDay: Math.min(window.startDay, visit.gaDays),
    endDay: Math.max(window.endDay, visit.gaDays),
  }), referenceWindow ?? timeline);
  const viewport = getGrowthViewport(
    comparison.startDay, comparison.endDay, selectedVisit?.gaDays ?? comparison.endDay, zoom,
  );
  const reference = references[metric.id];
  const profileId = data.status === 'ready' ? data.profileId : undefined;

  useEffect(() => {
    if (!profileId || !hasVisits) return;
    let active = true;
    const load = async () => {
      const loaded = await Promise.all(METRICS.map(async ({ id }): Promise<[GrowthMetric, ReferenceData]> => {
        try {
          const trajectory = await fetchPregnancyTrajectory(profileId, id, GROWTH_CHART_STANDARD);
          const references = indexGrowthReference(id, trajectory && {
            standard: trajectory.standard,
            metric: trajectory.metric,
            unit: trajectory.unit,
            version: trajectory.lms_version,
            points: trajectory.lms_curve,
          });
          return [id, { status: 'ready', value: { references, trajectory } }];
        } catch {
          return [id, { status: 'error' }];
        }
      }));
      if (active) setReferences(Object.fromEntries(loaded));
    };
    void load();
    return () => { active = false; };
  }, [profileId, hasVisits, refreshKey]);

  const chartReference = reference?.status === 'ready' ? reference.value : undefined;
  const curve = chartReference?.references;
  const trajectory = chartReference?.trajectory;
  const selectedTrajectory = selected && trajectory && curve
    ? getVerifiedTrajectoryDetails(trajectory, selected, points, curve)
    : undefined;
  const band = selected && selected.gaDays <= throughGaDays ? curve?.get(selected.gaDays) : undefined;
  const position = selected && band ? getGrowthPosition(selected.value, band) : undefined;
  const amberRange = { background: theme.badgeWarnBg, text: theme.badgeWarnText };
  const redRange = { background: theme.dangerBackground, text: theme.danger };
  const selectedRange = position === 'below' ? amberRange
    : position === 'above' ? redRange
    : { background: theme.tealSoft, text: theme.tealText };
  const clinicalResults = clinical.status === 'ready' ? clinical.value : EMPTY_CLINICAL_RESULTS;
  const savedResult = selected && getClinicalResult(clinicalResults, selected);
  const savedLevel = savedResult?.warning_level;
  const measurementLevel = getGrowthMeasurementLevel(position);
  const drop = selectedTrajectory?.dropAlert ? selectedTrajectory : undefined;
  const reviewLevel = getGrowthReviewLevel(savedLevel, Boolean(drop));
  const isDark = preferences.darkMode;
  const noticePalettes = {
    red: {
      bg: isDark ? '#2D171B' : '#FEF2F2', border: isDark ? '#6E2B33' : '#FECACA',
      iconBg: isDark ? '#452026' : '#FEE2E2', text: isDark ? '#FCA5A5' : '#B91C1C',
      icon: 'alert-circle-outline',
    },
    yellow: {
      bg: isDark ? '#2B2212' : '#FFFBEB', border: isDark ? '#5E461D' : '#FDE68A',
      iconBg: isDark ? '#3F3116' : '#FEF3C7', text: isDark ? '#FCD34D' : '#92400E',
      icon: 'warning-outline',
    },
    green: {
      bg: isDark ? '#102A23' : '#ECFDF5', border: isDark ? '#1E5242' : '#A7F3D0',
      iconBg: isDark ? '#173E33' : '#D1FAE5', text: isDark ? '#6EE7B7' : '#047857',
      icon: 'checkmark-circle-outline',
    },
  } as const;

  const notices: { id: string; level: ClinicalWarningLevel; title: string; lines: string[] }[] = [];
  if (measurementLevel && selected && band) {
    const value = formatGrowthValue(selected.value, isEn);
    const low = formatGrowthValue(band.p10, isEn);
    const high = formatGrowthValue(band.p90, isEn);
    notices.push({
      id: 'measurement',
      level: measurementLevel,
      title: measurementLevel === 'green'
        ? (isEn ? 'Within the reference range' : 'Trong khoảng tham chiếu')
        : measurementLevel === 'yellow'
          ? (isEn ? 'Below the reference range' : 'Dưới khoảng tham chiếu')
          : (isEn ? 'Above the reference range' : 'Trên khoảng tham chiếu'),
      lines: [isEn
        ? `${value} ${metric.unit} · Reference at this gestational age: ${low}–${high} ${metric.unit}.`
        : `${value} ${metric.unit} · Khoảng tham chiếu ở tuổi thai này từ ${low} đến ${high} ${metric.unit}.`],
    });
  }
  if (reviewLevel) {
    const lines = [];
    if (drop && drop.deltaPercentile != null && drop.previousPercentile != null) {
      const previous = formatGrowthValue(drop.previousPercentile, isEn);
      const current = formatGrowthValue(drop.percentile, isEn);
      const points = formatGrowthValue(Math.abs(drop.deltaPercentile), isEn);
      lines.push(isEn
        ? `The percentile fell ${points} points from P${previous} to P${current}. Share both scans with your care team.`
        : `Bách phân vị giảm ${points} điểm, từ P${previous} xuống P${current}. Mẹ hãy trao đổi với bác sĩ về hai lần siêu âm này.`);
    }
    if (savedLevel === 'red' || savedLevel === 'yellow') {
      lines.push(savedLevel === 'red'
        ? (isEn ? 'The saved assessment for this visit needs prompt clinical review.' : 'Đánh giá đã lưu cho lần khám này cần được bác sĩ xem sớm.')
        : (isEn ? 'The saved assessment for this visit recommends further follow-up.' : 'Đánh giá đã lưu cho lần khám này đề nghị theo dõi thêm.'));
    }
    notices.push({
      id: 'review',
      level: reviewLevel,
      title: reviewLevel === 'red'
        ? (isEn ? 'Visit needs prompt review' : 'Lần khám cần được xem sớm')
        : drop
          ? (isEn ? 'Growth trend needs follow-up' : 'Xu hướng tăng trưởng cần theo dõi')
          : (isEn ? 'Visit needs follow-up' : 'Lần khám cần theo dõi thêm'),
      lines,
    });
  }
  const pending = data.status === 'ready' && data.checkups.some(({ biometric_data, checkup_date }) =>
    biometric_data?.status === 'pending_verification' && typeof biometric_data[metric.id] === 'number'
    && (!selectedVisit || checkup_date >= selectedVisit.date),
  );

  const titleStyle = [styles.title, fontStyle(16, { lineHeight: 22, min: 14, max: 20 }), { color: theme.text }];
  const bodyStyle = [fontStyle(15, { lineHeight: 22, min: 13.5, max: 18.5 }), { color: theme.textSecondary }];
  const cardStyle = [styles.card, { backgroundColor: theme.surface, borderColor: theme.border }];

  const refresh = () => {
    setData({ status: 'loading' });
    setClinical({ status: 'loading' });
    setReferences({});
    setRefreshKey((key) => key + 1);
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.surface }]} edges={['top']}>
      <StatusBar style={preferences.darkMode ? 'light' : 'dark'} />
      <ScreenHeader
        title={isEn ? 'Growth charts' : 'Biểu đồ tăng trưởng'}
        onBack={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Home'))}
        rightIcon="help-circle-outline"
        onRightPress={openGuide}
        rightAccessibilityLabel={isEn ? 'How to read the chart' : 'Cách đọc biểu đồ'}
      />
      <ScrollView
        style={{ backgroundColor: theme.background }}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={data.status === 'loading' && refreshKey > 0} onRefresh={refresh} tintColor={theme.tealText} colors={[theme.tealText]} />}
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.metricScroll}
          contentContainerStyle={styles.metricButtons}
        >
          {METRICS.map((item) => {
            const isSelected = item.id === metric.id;
            const labelColor = isSelected ? theme.badgeGreenText : theme.text;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={item[language]}
                accessibilityState={{ selected: isSelected }}
                onPress={() => setMetricId(item.id)}
                style={({ pressed }) => [
                  styles.metricButton,
                  {
                    backgroundColor: isSelected ? theme.badgeGreenBg : theme.surface,
                    borderColor: isSelected ? theme.badgeGreenText : theme.border,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
              >
                <Text
                  numberOfLines={1}
                  style={[styles.metricLabel, fontStyle(14, { min: 12, max: 17 }), { color: labelColor }]}
                >
                  {item.short[language]}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {data.status !== 'ready' ? (
          <View style={[cardStyle, styles.state]} accessibilityLiveRegion="polite">
            {data.status === 'loading' ? (
              <>
                <ActivityIndicator color={theme.tealText} />
                <Text style={bodyStyle}>{isEn ? 'Loading ultrasound results…' : 'Đang tải kết quả siêu âm…'}</Text>
              </>
            ) : data.status === 'no-profile' ? (
              <>
                <Text style={titleStyle}>{isEn ? 'No active pregnancy profile' : 'Chưa có hồ sơ thai kỳ đang theo dõi'}</Text>
                <Text style={bodyStyle}>{isEn ? 'Open your profile to add your pregnancy details.' : 'Mẹ có thể cập nhật thông tin thai kỳ trong mục Hồ sơ.'}</Text>
                <Pressable onPress={() => navigation.navigate('Records')} accessibilityRole="button" style={[styles.action, { backgroundColor: theme.tealSoft }]}>
                  <Text style={[titleStyle, { color: theme.tealText }]}>{isEn ? 'Open profile' : 'Mở hồ sơ'}</Text>
                </Pressable>
              </>
            ) : (
              <>
                <Text style={titleStyle}>{isEn ? 'Couldn’t load ultrasound results' : 'Chưa thể tải kết quả siêu âm'}</Text>
                <Text style={bodyStyle}>{isEn ? 'Check your connection and try again.' : 'Mẹ kiểm tra kết nối rồi thử tải lại nhé.'}</Text>
                <Pressable onPress={refresh} accessibilityRole="button" style={[styles.action, { backgroundColor: theme.tealSoft }]}>
                  <Text style={[titleStyle, { color: theme.tealText }]}>{isEn ? 'Try again' : 'Thử lại'}</Text>
                </Pressable>
              </>
            )}
          </View>
        ) : !selectedVisit ? (
          <View style={[cardStyle, styles.state]} accessibilityLiveRegion="polite">
            <Text style={titleStyle}>{isEn ? 'No confirmed measurements for this metric' : 'Chưa có số đo đã xác nhận cho chỉ số này'}</Text>
            <Text style={bodyStyle}>
              {pending
                ? (isEn ? 'A result is waiting for confirmation. It will appear here once confirmed.' : 'Có kết quả đang chờ xác nhận. Sau khi được xác nhận, số đo sẽ xuất hiện ở đây.')
                : (isEn ? 'This chart will update once your ultrasound record contains this measurement.' : 'Biểu đồ sẽ cập nhật khi hồ sơ siêu âm có số đo này.')}
            </Text>
          </View>
        ) : (
          <>
            <View style={cardStyle}>
              <View style={styles.summaryRow}>
                <View style={styles.reading} accessibilityLiveRegion="polite">
                  <Text style={[fontStyle(16, { min: 14, max: 19 }), styles.summaryTitle, { color: theme.text }]}>
                    {METRIC_GUIDE[metric.id][language].cardTitle}
                  </Text>
                  <Text style={[fontStyle(30, { min: 25, max: 35 }), styles.value, { color: theme.text }]}>
                    {selected ? `${formatGrowthValue(selected.value, isEn)} ${metric.unit}` : '—'}
                  </Text>
                  <Text style={[fontStyle(13, { lineHeight: 19, min: 12, max: 16 }), { color: theme.muted }]}>
                    {formatGrowthAge(selectedVisit.gaDays, isEn)} · {isEn ? 'Scan' : 'Siêu âm'} {formatIsoToDmy(selectedVisit.date)}
                  </Text>
                  {!selected && (
                    <Text style={bodyStyle}>
                      {isEn ? 'No confirmed value for this metric at this scan.' : 'Lần siêu âm này chưa có số đo đã xác nhận cho chỉ số này.'}
                    </Text>
                  )}
                  {visits.length > 1 && (
                    <View style={styles.visitControls}>
                      {([
                        { offset: -1, label: isEn ? 'Previous scan' : 'Lần siêu âm trước', icon: 'chevron-back' },
                        { offset: 1, label: isEn ? 'Next scan' : 'Lần siêu âm sau', icon: 'chevron-forward' },
                      ] as const).map(({ offset, label, icon }) => {
                        const visit = visits[index + offset];
                        return (
                          <Pressable
                            key={offset}
                            accessibilityRole="button"
                            accessibilityLabel={label}
                            accessibilityState={{ disabled: !visit }}
                            disabled={!visit}
                            onPress={() => visit && setSelectedId(visit.id)}
                            style={[styles.visitButton, { backgroundColor: theme.surfaceAlt, opacity: visit ? 1 : 0.4 }]}
                          >
                            <Ionicons name={icon} size={18} color={theme.text} />
                          </Pressable>
                        );
                      })}
                      <Text style={[fontStyle(12, { min: 11, max: 15 }), styles.visitCounter, { color: theme.muted }]}>
                        {isEn ? `Scan ${index + 1}/${visits.length}` : `Lần ${index + 1}/${visits.length}`}
                      </Text>
                    </View>
                  )}
                </View>
                <View style={[styles.heroCircle, { backgroundColor: theme.tealSoft, borderColor: theme.tealBorder }]}>
                  <Image source={require('../assets/home.png')} style={styles.heroImage} resizeMode="cover" />
                  <View style={[styles.heartBadge, { backgroundColor: theme.surface, borderColor: theme.tealBorder }]}>
                    <Ionicons name="heart" size={13} color={colors.primary} />
                  </View>
                </View>
              </View>
            </View>

            {notices.map(({ id, level, title, lines }) => {
              const palette = noticePalettes[level];
              return (
                <View
                  key={id}
                  style={[cardStyle, styles.statusBanner, { backgroundColor: palette.bg, borderColor: palette.border }]}
                  accessibilityLiveRegion="polite"
                >
                  <View style={[styles.statusIconBox, { backgroundColor: palette.iconBg, borderWidth: 0 }]}>
                    <Ionicons name={palette.icon} size={22} color={palette.text} />
                  </View>
                  <View style={styles.statusContent}>
                    <Text style={[fontStyle(16, { min: 14, max: 19 }), styles.title, { color: palette.text }]}>
                      {title}
                    </Text>
                    {lines.map((line) => <Text key={line} style={bodyStyle}>{line}</Text>)}
                  </View>
                </View>
              );
            })}

            <View style={cardStyle}>
              <Text accessibilityRole="header" style={[fontStyle(17, { min: 15, max: 20 }), styles.title, { color: theme.text }]}>
                {isEn ? 'Baby’s growth progress' : 'Quá trình tăng trưởng của bé'}
              </Text>
              <Text style={[fontStyle(12.5, { min: 11.5, max: 15 }), { color: theme.muted }]}>
                {metric.id === 'bpd'
                  ? (isEn ? 'WHO 2017 · Outer–inner BPD' : 'WHO 2017 · BPD đo ngoài–trong')
                  : 'WHO 2017 · P10–P90'}
              </Text>
              <FetalGrowthChart
                unit={metric.unit}
                measurements={points}
                references={curve}
                throughGaDays={throughGaDays}
                viewport={viewport}
                zoom={zoom}
                onZoomChange={setZoom}
                selectedId={selectedVisit.id}
                selectedGaDays={selectedVisit.gaDays}
                onSelect={setSelectedId}
              />
              {reference?.status === 'error' && (
                <Text style={bodyStyle} accessibilityLiveRegion="polite">
                  {isEn ? 'Couldn’t load growth data. Pull down to retry.' : 'Tải dữ liệu tăng trưởng chưa thành công. Mẹ kéo xuống để thử lại.'}
                </Text>
              )}
              {pending && (
                <Text style={bodyStyle}>
                  {isEn ? 'A more recent result is waiting for confirmation.' : 'Có kết quả gần đây đang chờ xác nhận.'}
                </Text>
              )}
              <View style={[styles.hintBox, { backgroundColor: theme.surfaceAlt }]}>
                <Ionicons name="information-circle-outline" size={20} color={theme.tealText} />
                <View style={[styles.hintDivider, { backgroundColor: theme.border }]} />
                <Text style={[fontStyle(13, { lineHeight: 19, min: 12, max: 16 }), styles.hintText, { color: theme.muted }]}>
                  {METRIC_GUIDE[metric.id][language].chartHint}
                </Text>
              </View>
            </View>

            <View style={cardStyle}>
              <View style={styles.learnRow}>
                <View style={[styles.learnIconBox, { backgroundColor: theme.tealSoft }]}>
                  <Ionicons name="book-outline" size={20} color={theme.tealText} />
                </View>
                <View style={styles.learnTextWrap}>
                  <Text accessibilityRole="header" style={titleStyle}>
                    {isEn ? 'Learn more about this measurement' : 'Hiểu thêm về chỉ số này'}
                  </Text>
                  <Text style={bodyStyle}>{METRIC_GUIDE[metric.id][language].summary}</Text>
                </View>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={openGuide}
                style={[styles.deepDiveButton, { backgroundColor: theme.tealSoft }]}
              >
                <Text style={[fontStyle(14, { min: 13, max: 17 }), styles.deepDiveLabel, { color: theme.tealText }]}>
                  {isEn ? 'View detailed guide' : 'Xem thông tin chuyên sâu'}
                </Text>
                <Ionicons name="chevron-forward" size={18} color={theme.tealText} />
              </Pressable>
            </View>

            <View style={styles.disclaimerRow}>
              <Ionicons name="information-circle-outline" size={15} color={theme.muted} />
              <Text style={[fontStyle(12, { lineHeight: 17, min: 11, max: 15 }), styles.disclaimerText, { color: theme.muted }]}>
                {isEn
                  ? 'This information supports tracking and does not replace a doctor’s diagnosis.'
                  : 'Thông tin mang tính hỗ trợ theo dõi, không thay thế chẩn đoán của bác sĩ.'}
              </Text>
            </View>
          </>
        )}
      </ScrollView>

      <Modal transparent visible={showInfo} animationType="slide" onRequestClose={() => setShowInfo(false)}>
        <View style={[styles.overlay, { backgroundColor: theme.overlay }]}>
          <Pressable style={StyleSheet.absoluteFill} accessible={false} onPress={() => setShowInfo(false)} />
          <View
            accessibilityViewIsModal
            style={[
              styles.sheet,
              {
                backgroundColor: theme.surface,
                borderColor: theme.border,
                paddingBottom: Math.max(insets.bottom, 16),
              },
            ]}
          >
            <View style={[styles.sheetHeader, { borderBottomColor: theme.border }]}>
              <View style={[styles.bulbCircle, { backgroundColor: theme.badgeWarnBg }]}>
                <Ionicons name="bulb-outline" size={22} color={theme.badgeWarnText} />
              </View>
              <View style={styles.sheetHeaderText}>
                <Text accessibilityRole="header" style={[fontStyle(17, { min: 15, max: 20 }), styles.title, { color: theme.text }]}>
                  {METRIC_GUIDE[metric.id][language].modalTitle}
                </Text>
                <Text style={[fontStyle(13, { min: 12, max: 16 }), { color: theme.muted }]}>
                  {isEn ? 'Simple guide for expecting moms' : 'Giải thích siêu dễ hiểu cho mẹ bầu'}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={isEn ? 'Close' : 'Đóng'}
                onPress={() => setShowInfo(false)}
                style={[styles.closeCircle, { backgroundColor: theme.surfaceAlt }]}
              >
                <Ionicons name="close" size={20} color={theme.text} />
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={styles.guideContent} showsVerticalScrollIndicator={false}>
              <View style={styles.modalSection}>
                <Text accessibilityRole="header" style={titleStyle}>
                  {METRIC_GUIDE[metric.id][language].whatTitle}
                </Text>
                <View style={[styles.whatCard, { backgroundColor: theme.tealSoft, borderColor: theme.tealBorder }]}>
                  <Image source={require('../assets/home.png')} style={styles.modalIllustration} resizeMode="cover" />
                  <Text style={[fontStyle(14, { lineHeight: 20, min: 13, max: 17 }), styles.whatBody, { color: theme.text }]}>
                    {METRIC_GUIDE[metric.id][language].whatBody}
                  </Text>
                </View>
              </View>

              <View style={styles.modalSection}>
                <Text accessibilityRole="header" style={titleStyle}>
                  {isEn ? '2. How does this measurement compare?' : '2. So với khoảng tham chiếu ở tuổi thai này'}
                </Text>
                <View style={styles.zoneRow}>
                  <View style={[styles.zoneBox, { backgroundColor: amberRange.background, borderColor: theme.border }]}>
                    <View style={[styles.zoneDot, { backgroundColor: amberRange.text }]} />
                    <Text style={[fontStyle(12, { min: 11, max: 14 }), styles.zoneLabel, { color: amberRange.text }]}>
                      {isEn ? 'Below range' : 'Nhỏ hơn chuẩn'}
                    </Text>
                    <View style={[styles.zoneBar, { backgroundColor: position === 'below' ? amberRange.text : theme.border }]} />
                  </View>
                  <View style={[styles.zoneBox, styles.zoneBoxWide, { backgroundColor: theme.tealSoft, borderColor: theme.tealBorder }]}>
                    <View style={[styles.zoneDot, { backgroundColor: colors.primary }]} />
                    <Text style={[fontStyle(12, { min: 11, max: 14 }), styles.zoneLabel, { color: theme.tealText }]}>
                      {isEn ? 'Within range' : 'Trong khoảng tham chiếu'}
                    </Text>
                    <View style={[styles.zoneBar, { backgroundColor: position === 'within' ? colors.primary : theme.border }]} />
                  </View>
                  <View style={[styles.zoneBox, { backgroundColor: redRange.background, borderColor: theme.dangerBorder }]}>
                    <View style={[styles.zoneDot, { backgroundColor: redRange.text }]} />
                    <Text style={[fontStyle(12, { min: 11, max: 14 }), styles.zoneLabel, { color: redRange.text }]}>
                      {isEn ? 'Above range' : 'Lớn hơn chuẩn'}
                    </Text>
                    <View style={[styles.zoneBar, { backgroundColor: position === 'above' ? redRange.text : theme.border }]} />
                  </View>
                </View>

                {selected && (
                  <View style={[styles.pointerCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                    <Text style={[fontStyle(14, { min: 13, max: 17 }), styles.pointerTitle, { color: theme.text }]}>
                      {isEn
                        ? `Your baby (${formatGrowthValue(selected.value, true)} ${metric.unit}) · ${formatGrowthAge(selected.gaDays, true)}`
                        : `Bé của mẹ (${formatGrowthValue(selected.value, false)} ${metric.unit}) · ${formatGrowthAge(selected.gaDays, false)}`}
                    </Text>
                    {position && <View
                      style={[
                        styles.pointerStatusPill,
                        {
                          backgroundColor: selectedRange.background,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          fontStyle(12, { min: 11, max: 15 }),
                          styles.pointerStatusText,
                          {
                            color: selectedRange.text,
                          },
                        ]}
                      >
                        {position === 'below'
                          ? (isEn ? 'CURRENTLY BELOW EXPECTED RANGE' : 'CHỈ SỐ ĐANG NHỎ HƠN CHUẨN')
                          : position === 'above'
                            ? (isEn ? 'CURRENTLY ABOVE EXPECTED RANGE' : 'CHỈ SỐ ĐANG LỚN HƠN CHUẨN')
                            : (isEn ? 'WITHIN THE REFERENCE RANGE' : 'CHỈ SỐ TRONG KHOẢNG THAM CHIẾU')}
                      </Text>
                    </View>}
                  </View>
                )}

                <View style={[styles.tipBox, { backgroundColor: theme.surfaceAlt }]}>
                  <Ionicons name="bulb-outline" size={18} color={theme.badgeWarnText} />
                  <Text style={[fontStyle(13, { lineHeight: 19, min: 12, max: 16 }), styles.tipText, { color: theme.text }]}>
                    {isEn
                      ? 'These colors show how this measurement compares with the reference range at the time of the scan.'
                      : 'Màu cho biết vị trí của số đo so với khoảng tham chiếu ở tuổi thai của lần siêu âm.'}
                  </Text>
                </View>
              </View>

              <View style={styles.modalSection}>
                <Text accessibilityRole="header" style={titleStyle}>
                  {isEn ? '3. What should mom do now?' : '3. Mẹ bầu cần làm gì lúc này?'}
                </Text>
                <View style={[styles.actionTipRow, { borderColor: theme.border, backgroundColor: theme.surface }]}>
                  <Ionicons name="restaurant-outline" size={19} color={theme.tealText} />
                  <Text style={[bodyStyle, styles.actionTipText]}>
                    {isEn ? 'Eat balanced, nutritious meals without forcing yourself to overeat.' : 'Ăn uống đủ chất, không cần ép ăn quá nhiều.'}
                  </Text>
                </View>
                <View style={[styles.actionTipRow, { borderColor: theme.border, backgroundColor: theme.surface }]}>
                  <Ionicons name="footsteps-outline" size={19} color={theme.tealText} />
                  <Text style={[bodyStyle, styles.actionTipText]}>
                    {isEn ? 'Notice your baby’s kicks every day. Steady movement is a reassuring sign.' : 'Theo dõi con đạp (máy) mỗi ngày. Con đạp đều là con khỏe!'}
                  </Text>
                </View>
                <View style={[styles.actionTipRow, { borderColor: theme.border, backgroundColor: theme.surface }]}>
                  <Ionicons name="calendar-outline" size={19} color={theme.tealText} />
                  <Text style={[bodyStyle, styles.actionTipText]}>
                    {isEn ? 'Attend your scheduled prenatal checkups with your doctor.' : 'Đi khám thai đúng lịch hẹn với bác sĩ.'}
                  </Text>
                </View>

                <View style={[styles.warningBanner, { backgroundColor: theme.badgeWarnBg }]}>
                  <View style={styles.warningBannerHeader}>
                    <Ionicons name="warning" size={18} color={theme.badgeWarnText} />
                    <Text style={[fontStyle(14, { min: 13, max: 17 }), styles.title, { color: theme.badgeWarnText }]}>
                      {isEn ? 'Warning signs (Very important):' : 'Dấu hiệu cần lưu ý (Rất quan trọng):'}
                    </Text>
                  </View>
                  <Text style={[fontStyle(13, { lineHeight: 19, min: 12, max: 16 }), { color: theme.text }]}>
                    {isEn
                      ? 'If your baby suddenly moves much less than usual, contact your doctor or visit the clinic right away.'
                      : 'Nếu thấy con bỗng dưng lười đạp, ít cử động hơn hẳn mọi ngày: Hãy báo bác sĩ hoặc đi khám ngay, đừng tự đoán mẹ nhé.'}
                  </Text>
                </View>
              </View>

              <Pressable
                accessibilityRole="button"
                onPress={() => setShowSources((prev) => !prev)}
                style={[styles.sourcesToggle, { borderColor: theme.border }]}
              >
                <Text style={[fontStyle(13, { min: 12, max: 16 }), styles.sourcesToggleLabel, { color: theme.muted }]}>
                  {isEn ? 'Supporting publications & reference tables' : 'Tài liệu chuyên môn & bảng tham chiếu'}
                </Text>
                <Ionicons name={showSources ? 'chevron-up' : 'chevron-down'} size={17} color={theme.muted} />
              </Pressable>

              {showSources && (
                <View style={[styles.sourcesContainer, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}>
                  <Text style={bodyStyle}>
                    {isEn
                      ? 'All five charts use the WHO 2017 reference. The shaded range is P10–P90.'
                      : 'Cả 5 biểu đồ sử dụng bảng WHO 2017. Dải màu biểu thị khoảng P10–P90.'}
                  </Text>
                  <Pressable
                    accessibilityRole="link"
                    style={styles.sourceLink}
                    onPress={() => openSource(WHO_TABLES_URL)}
                  >
                    <Text style={[titleStyle, { color: theme.tealText }]}>
                      {isEn ? 'Published WHO 2017 tables' : 'Các bảng công bố WHO 2017'}
                    </Text>
                    <Text style={bodyStyle}>{metric[language]} · P10–P90</Text>
                  </Pressable>
                  {REFERENCES.map((source) => (
                    <Pressable
                      key={source.url}
                      accessibilityRole="link"
                      style={styles.sourceLink}
                      onPress={() => openSource(source.url)}
                    >
                      <Text style={[titleStyle, { color: theme.tealText }]}>{source.title}</Text>
                      <Text style={bodyStyle}>{source[language]}</Text>
                    </Pressable>
                  ))}
                  {sourceLinkError && (
                    <Text style={bodyStyle} accessibilityLiveRegion="polite">
                      {isEn ? 'Couldn’t open the publication.' : 'Chưa mở được tài liệu.'}
                    </Text>
                  )}
                </View>
              )}
            </ScrollView>

            <Pressable
              accessibilityRole="button"
              style={[styles.primaryCta, { backgroundColor: colors.primary }]}
              onPress={() => setShowInfo(false)}
            >
              <Text style={[fontStyle(15, { min: 14, max: 18 }), styles.primaryCtaText, { color: colors.white }]}>
                {isEn ? 'Got it • Close' : 'Đã hiểu rồi • Đóng'}
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { width: '100%', maxWidth: 640, alignSelf: 'center', padding: 16, paddingBottom: 28, gap: 13 },
  metricScroll: { flexGrow: 0, marginHorizontal: -16 },
  metricButtons: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 2 },
  metricButton: { flexShrink: 0, minHeight: 40, paddingHorizontal: 14, paddingVertical: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderRadius: 20 },
  metricLabel: { fontWeight: '600', textAlign: 'center' },
  title: { fontWeight: '700' },
  card: { borderWidth: 1, borderRadius: 18, padding: 15, gap: 10 },
  state: { paddingVertical: 21, alignItems: 'flex-start', gap: 9 },
  summaryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  summaryTitle: { fontWeight: '700' },
  reading: { flex: 1, gap: 3 },
  value: { fontWeight: '800' },
  visitControls: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  visitButton: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  visitCounter: { fontWeight: '600', paddingHorizontal: 4 },
  heroCircle: { width: 78, height: 78, borderRadius: 39, borderWidth: 1, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  heroImage: { width: 66, height: 66, borderRadius: 33 },
  heartBadge: { position: 'absolute', top: 0, left: 0, width: 24, height: 24, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  statusBanner: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  statusIconBox: { width: 42, height: 42, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  statusContent: { flex: 1, gap: 3 },
  hintBox: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, padding: 11 },
  hintDivider: { width: 1, alignSelf: 'stretch' },
  hintText: { flex: 1 },
  learnRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  learnIconBox: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  learnTextWrap: { flex: 1, gap: 3 },
  deepDiveButton: { minHeight: 44, borderRadius: 12, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  deepDiveLabel: { fontWeight: '700' },
  disclaimerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 8, paddingTop: 2 },
  disclaimerText: { flexShrink: 1, textAlign: 'center' },
  action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 11, alignSelf: 'flex-start', marginTop: 3 },
  overlay: { flex: 1, justifyContent: 'flex-end' },
  sheet: { width: '100%', maxWidth: 640, alignSelf: 'center', maxHeight: '90%', borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, borderBottomWidth: 0, paddingHorizontal: 16, paddingTop: 16, gap: 12 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingBottom: 12, borderBottomWidth: 1 },
  bulbCircle: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  sheetHeaderText: { flex: 1, gap: 2 },
  closeCircle: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  guideContent: { gap: 16, paddingBottom: 8 },
  modalSection: { gap: 10 },
  whatCard: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 16, padding: 12 },
  modalIllustration: { width: 72, height: 72, borderRadius: 12 },
  whatBody: { flex: 1 },
  zoneRow: { flexDirection: 'row', gap: 6 },
  zoneBox: { flex: 1, borderWidth: 1, borderRadius: 12, padding: 8, alignItems: 'center', gap: 6 },
  zoneBoxWide: { flex: 1.4 },
  zoneDot: { width: 10, height: 10, borderRadius: 5 },
  zoneLabel: { fontWeight: '600', textAlign: 'center' },
  zoneBar: { width: '100%', height: 4, borderRadius: 2 },
  pointerCard: { borderWidth: 1, borderRadius: 14, padding: 12, alignItems: 'center', gap: 6 },
  pointerTitle: { fontWeight: '700', textAlign: 'center' },
  pointerStatusPill: { borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5 },
  pointerStatusText: { fontWeight: '700', textAlign: 'center' },
  tipBox: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, borderRadius: 12, padding: 11 },
  tipText: { flex: 1 },
  actionTipRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  actionTipText: { flex: 1 },
  warningBanner: { borderRadius: 12, padding: 12, gap: 5 },
  warningBannerHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sourcesToggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  sourcesToggleLabel: { fontWeight: '600', flex: 1 },
  sourcesContainer: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 10 },
  sourceLink: { minHeight: 44, justifyContent: 'center' },
  primaryCta: { minHeight: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  primaryCtaText: { fontWeight: '700' },
});
