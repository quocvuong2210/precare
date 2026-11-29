import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { MainTabParamList } from '../navigation/MainTabs';
import FetalGrowthChart from '../components/FetalGrowthChart';
import ScreenHeader from '../components/ScreenHeader';
import { useAppSettings } from '../context/AppSettingsContext';
import {
  fetchCheckupHistoryFromDB,
  fetchClinicalRuleResults,
  fetchGrowthReferenceCurve,
  fetchPregnancyProfileFromDB,
  fetchPregnancyTrajectory,
  type CheckupRecordFromDB,
  type ClinicalRuleResult,
  type GrowthMetric,
  type GrowthReferencePoint,
  type PregnancyTrajectory,
} from '../services/api';
import { formatIsoToDmy } from '../utils/date';
import {
  formatGrowthAge,
  formatGrowthValue,
  getClinicalResult,
  getGrowthHorizon,
  getGrowthMeasurements,
  getGrowthPosition,
  getGrowthWarningLevel,
  getVerifiedTrajectoryDetails,
  selectGrowthReferences,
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

const INTERGROWTH_TABLE_ROOT = 'https://intergrowth21.com/sites/default/files/2023-01/';
const INTERGROWTH_TABLES: Record<GrowthMetric, string> = {
  efw: 'grow_efw_ct_table_values.pdf',
  bpd: 'grow_fetal-ct_bpd_table.pdf',
  hc: 'grow_fetal-ct_hc_table.pdf',
  ac: 'grow_fetal-ct_ac_table.pdf',
  fl: 'grow_fetal-ct_fl_table.pdf',
};

const REFERENCES = [
  { title: 'ISUOG (2019)', vi: 'Hướng dẫn đọc sinh trắc và tăng trưởng theo tuổi thai', en: 'Guidance on fetal biometry and growth', url: 'https://doi.org/10.1002/uog.20272' },
  { title: 'INTERGROWTH-21st (2014)', vi: 'Kích thước thai theo các lần siêu âm', en: 'Fetal size from serial ultrasound measurements', url: 'https://pubmed.ncbi.nlm.nih.gov/25209488/' },
  { title: 'INTERGROWTH-21st (2017)', vi: 'Tham chiếu cân nặng ước tính của thai', en: 'Estimated fetal weight standards', url: 'https://doi.org/10.1002/uog.17347' },
  { title: 'Hadlock (1984)', vi: 'Ước tính cân nặng thai bằng siêu âm', en: 'Ultrasound estimation of fetal weight', url: 'https://pubmed.ncbi.nlm.nih.gov/6691115/' },
  { title: 'Hadlock (1991)', vi: 'Tham chiếu cân nặng theo tuổi thai', en: 'Fetal weight reference by gestational age', url: 'https://pubmed.ncbi.nlm.nih.gov/1887021/' },
  { title: 'Cole và Green (1992)', vi: 'Phương pháp LMS để tính đường phân vị', en: 'The LMS method for centile curves', url: 'https://pubmed.ncbi.nlm.nih.gov/1518992/' },
  { title: 'NIST', vi: 'Mốc z của phân phối chuẩn cho P5 và P95', en: 'Standard normal z-scores for P5 and P95', url: 'https://www.itl.nist.gov/div898/handbook/eda/section3/eda3671.htm' },
] as const;

const CLINICAL_COPY = {
  red: {
    vi: { title: 'Cần bác sĩ xem sớm', body: 'Mẹ hãy liên hệ bác sĩ để được hướng dẫn về kết quả này.' },
    en: { title: 'Needs prompt clinical review', body: 'Contact your care team to discuss this result.' },
  },
  yellow: {
    vi: { title: 'Cần theo dõi thêm', body: 'Mẹ hãy trao đổi với bác sĩ về kết quả lần khám này.' },
    en: { title: 'Needs follow-up', body: 'Discuss this scan result with your care team.' },
  },
  green: {
    vi: { title: 'Theo dõi định kỳ', body: 'Mẹ có thể trao đổi về số đo này với bác sĩ trong lần khám định kỳ.' },
    en: { title: 'Routine follow-up', body: 'You can discuss this measurement with your care team at your next scheduled visit.' },
  },
};

export default function ChartsScreen({ navigation }: BottomTabScreenProps<MainTabParamList, 'Charts'>) {
  const { preferences, theme, fontStyle } = useAppSettings();
  const language = preferences.language;
  const isEn = language === 'en';
  const [data, setData] = useState<ChartData>({ status: 'loading' });
  const [refreshKey, setRefreshKey] = useState(0);
  const [clinical, setClinical] = useState<RemoteData<ClinicalRuleResult[]>>({ status: 'loading' });
  const [references, setReferences] = useState<Partial<Record<GrowthMetric, ReferenceData>>>({});
  const [metricId, setMetricId] = useState<GrowthMetric | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showInfo, setShowInfo] = useState(false);
  const [sourceLinkError, setSourceLinkError] = useState(false);

  const openGuide = () => {
    setSourceLinkError(false);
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

  const series = useMemo(() => {
    const checkups = data.status === 'ready' ? data.checkups : [];
    return METRICS.map((metric) => ({ metric, points: getGrowthMeasurements(checkups, metric.id) }));
  }, [data]);
  const current = series.find(({ metric }) => metric.id === metricId)
    ?? series.find(({ points }) => points.length > 0)
    ?? series[0];
  const { metric, points } = current;
  const selectedIndex = points.findIndex(({ id }) => id === selectedId);
  const index = selectedIndex >= 0 ? selectedIndex : points.length - 1;
  const selected = points[index];
  const hasMeasurements = points.length > 0;
  const reference = references[metric.id];
  const profileId = data.status === 'ready' ? data.profileId : undefined;

  useEffect(() => {
    if (!profileId || !hasMeasurements || reference) return;
    let active = true;
    const load = async () => {
      const preferredTrajectory = await fetchPregnancyTrajectory(profileId, metric.id).catch(() => null);
      if (!active) return;
      const [preferred, fallback] = await Promise.all([
        preferredTrajectory ? {
          standard: preferredTrajectory.standard,
          metric: preferredTrajectory.metric,
          unit: preferredTrajectory.unit,
          version: preferredTrajectory.lms_version,
          points: preferredTrajectory.lms_curve,
        } : fetchGrowthReferenceCurve('intergrowth_21st', metric.id),
        fetchGrowthReferenceCurve('hadlock', metric.id, preferredTrajectory?.lms_version).catch(() => null),
      ]);
      if (!active) return;

      const references = selectGrowthReferences(metric.id, points, preferred, fallback);
      const standard = references.values().next().value?.standard;
      const trajectory = standard === 'hadlock' && preferredTrajectory
        ? await fetchPregnancyTrajectory(profileId, metric.id, standard, preferredTrajectory.lms_version).catch(() => null)
        : preferredTrajectory;
      if (active) setReferences((current) => ({ ...current, [metric.id]: { status: 'ready', value: { references, trajectory } } }));
    };
    void load().catch(() => {
      if (active) setReferences((current) => ({ ...current, [metric.id]: { status: 'error' } }));
    });
    return () => { active = false; };
  }, [profileId, hasMeasurements, metric.id, points, reference, refreshKey]);

  const chartReference = reference?.status === 'ready' ? reference.value : undefined;
  const curve = chartReference?.references;
  const trajectory = chartReference?.trajectory;
  const trajectoryByCheckup = useMemo(() => {
    const details = new Map<string, NonNullable<ReturnType<typeof getVerifiedTrajectoryDetails>>>();
    if (!trajectory || !curve) return details;
    for (const point of points) {
      const detail = getVerifiedTrajectoryDetails(trajectory, point, points, curve);
      if (detail) details.set(point.id, detail);
    }
    return details;
  }, [trajectory, points, curve]);
  const dropCheckups = useMemo(() => new Set(
    [...trajectoryByCheckup].filter(([, detail]) => detail.dropAlert).map(([id]) => id),
  ), [trajectoryByCheckup]);
  const selectedTrajectory = selected && trajectoryByCheckup.get(selected.id);
  const throughGaDays = getGrowthHorizon(data.status === 'ready' ? data.currentGaDays : undefined, points);
  const band = selected && selected.gaDays <= throughGaDays ? curve?.get(selected.gaDays) : undefined;
                  { color: theme.tealText, backgroundColor: theme.tealSoft },
                ]}
              >
                ~{value}{metric.unit}
              </Text>
            </View>
            <GrowthChart metric={metric} selected={selected} onSelect={setSelected} />
            <View style={s.legend}>
              <View style={s.legendItem}>
                <View style={[s.legendBox, { backgroundColor: theme.tealSoft }]} />
                <Text style={[s.legendText, fontStyle(12.5, { min: 11.5 }), { color: theme.muted }]}>
                  {isEn ? 'Reference band' : 'Khoảng minh họa'}
                </Text>
              </View>
              <View style={s.legendItem}>
                <View style={s.legendLine} />
                <Text style={[s.legendText, fontStyle(12.5, { min: 11.5 }), { color: theme.muted }]}>
                  {isEn ? 'Baby metrics' : 'Chỉ số của bé'}
                </Text>
              </View>
            </View>
          </View>

          <View style={[s.card, s.explanation, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[s.cardTitle, fontStyle(16, { lineHeight: 22, min: 14.5 }), { color: theme.text }]}>
              {isEn ? 'PreCare Clinical Notes:' : 'Chuyên gia PreCare giải thích:'}
            </Text>
            <Text style={[s.explanationText, fontStyle(15, { lineHeight: 23, min: 14 }), { color: theme.muted }]}>
              {isEn
                ? `At week ${weeks[selected]}, the illustrative ${metricLabel.toLowerCase()} is ${value} ${metric.unit}. Tap points on the chart to inspect weekly changes or choose another metric above.`
                : `Ở tuần ${weeks[selected]}, ${metricLabel.toLowerCase()} trong ví dụ là ${value} ${metric.unit}. Chạm vào các mốc trên biểu đồ để xem sự thay đổi theo từng tuần, hoặc chọn chỉ số khác ở phía trên.`}
            </Text>
            <Text style={[s.explanationText, fontStyle(15, { lineHeight: 23, min: 14 }), { color: theme.muted }]}>
              {isEn
                ? 'This chart displays illustrative interface data. Confirmed checkup records and validated percentile ranges are required for clinical growth assessment.'
                : 'Đây là dữ liệu minh họa giao diện. Cần có kết quả khám và khoảng tham chiếu đã được xác thực để đánh giá tăng trưởng của bé.'}
            </Text>
          </View>
          <Text style={[s.footnote, fontStyle(12.5, { lineHeight: 18, min: 11.5 }), { color: theme.muted }]}>
            {isEn
              ? '* Disclaimer: Reference curves and figures are informational only and do not replace direct consultation with your obstetrician.'
              : '* Khuyến cáo: Các chỉ số và thông số chỉ mang tính chất tham khảo dựa trên kết quả siêu âm định kỳ, không thay thế cho tư vấn trực tiếp của bác sĩ sản khoa phụ trách.'}
          </Text>
          <View style={s.demoNote}>
            <Ionicons name="information-circle-outline" size={15} color={theme.muted} />
            <Text style={[s.demoText, fontStyle(12.5, { min: 11.5 }), { color: theme.muted }]}>
              {isEn ? 'Illustrative data · Not linked to checkup records' : 'Dữ liệu minh họa · Chưa kết nối hồ sơ khám'}
            </Text>
          </View>
        </View>
      </ScrollView>

      <Modal transparent visible={showInfo} animationType="fade" onRequestClose={() => setShowInfo(false)}>
        <View style={[s.overlay, { backgroundColor: theme.overlay }]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityRole="button"
            accessibilityLabel={isEn ? 'Close info' : 'Đóng thông tin'}
            onPress={() => setShowInfo(false)}
          />
          <View accessibilityViewIsModal style={[s.dialog, { backgroundColor: theme.surface }]}>
            <Text style={[s.cardTitle, fontStyle(16, { lineHeight: 22, min: 14.5 }), { color: theme.text }]}>
              {isEn ? 'About growth charts' : 'Về biểu đồ tăng trưởng'}
            </Text>
            <Text style={[s.explanationText, fontStyle(15, { lineHeight: 23, min: 14 }), { color: theme.muted }]}>
              {isEn
                ? 'Select a metric and tap any data point or week label to view values. Current values and bands are UI sample data, not your medical record.'
                : 'Chọn một chỉ số và chạm vào điểm đo hoặc mốc tuần để xem giá trị tương ứng. Các giá trị và vùng màu đang dùng dữ liệu minh họa, chưa phải kết quả khám của mẹ hoặc tiêu chuẩn y khoa.'}
            </Text>
            <Pressable accessibilityRole="button" style={s.closeButton} onPress={() => setShowInfo(false)}>
              <Text style={[s.closeText, fontStyle(15, { min: 14 })]}>{isEn ? 'Got it' : 'Đã hiểu'}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1 },
  header: { height: 56, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, borderBottomWidth: 1 },
  headerButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 18, fontWeight: '700', flexShrink: 1 },
  content: { paddingBottom: 24, width: '100%', maxWidth: 600, alignSelf: 'center' },
  selectorButton: { minHeight: 44, paddingHorizontal: 18, paddingVertical: 10, borderWidth: 1, borderRadius: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  selectorText: { fontSize: 15, fontWeight: '500' },
  option: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 18 },
  body: { padding: 18 },
  card: { borderWidth: 1, borderRadius: 16, padding: 15 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14 },
  cardTitle: { fontSize: 16, fontWeight: '700', lineHeight: 22 },
  subtitle: { fontSize: 13.5, marginTop: 3, lineHeight: 19 },
  valueBadge: { fontSize: 14, fontWeight: '700', paddingHorizontal: 9, paddingVertical: 6, borderRadius: 5, overflow: 'hidden' },
  chart: { height: 198, borderRadius: 10, position: 'relative' },
  range: { position: 'absolute' },
  gridline: { position: 'absolute', height: 1 },
  yLabel: { position: 'absolute', left: 0, width: 42, textAlign: 'right', fontSize: 10.5 },
  segment: { position: 'absolute', height: 2, borderRadius: 1 },
  pointTarget: { position: 'absolute', width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  dot: { height: 4, width: 4, backgroundColor: colors.primary, borderRadius: 2, borderWidth: 1, borderColor: colors.white },
  selectedDot: { height: 10, width: 10, borderRadius: 5, borderWidth: 3, backgroundColor: '#FB7185', borderColor: '#FFD5DD' },
  weekTarget: { position: 'absolute', top: 167, width: 40, height: 30, alignItems: 'center', justifyContent: 'center' },
  week: { fontSize: 11.5 },
  legend: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 14, paddingTop: 13 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendBox: { width: 10, height: 9 },
  legendLine: { width: 12, height: 2, backgroundColor: colors.primary },
  legendText: { fontSize: 12.5 },
  explanation: { marginTop: 18 },
  explanationText: { fontSize: 15, lineHeight: 23, marginTop: 9 },
  footnote: { marginTop: 18, fontSize: 12.5, lineHeight: 18, fontWeight: '600' },
  demoNote: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 14 },
  demoText: { fontSize: 12.5, flexShrink: 1 },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  dialog: { width: '100%', maxWidth: 420, borderRadius: 18, padding: 22 },
  closeButton: { minHeight: 44, backgroundColor: colors.primary, borderRadius: 8, padding: 13, alignItems: 'center', justifyContent: 'center', marginTop: 20 },
  closeText: { color: colors.white, fontSize: 15, fontWeight: '600' },
});
