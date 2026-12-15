import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import ReportPdfPreview from '../../components/ReportPdfPreview';
import ScreenHeader from '../../components/ScreenHeader';
import { useAppSettings } from '../../context/AppSettingsContext';
import type { RootStackParamList } from '../../navigation/AppNavigator';
import { exportPatientReport, fetchReportProfileId, previewPatientReport } from '../../services/report.service';
import { prepareReportPdf, type ReportPdf } from '../../utils/reportPdf';

type ReportState =
  | { status: 'loading' | 'missing' | 'profile-error' }
  | { status: 'ready'; profileId: string; pdf: ArrayBuffer | null };

type PreparedReport = { profileId: string; file: ReportPdf; savedOnServer: boolean };
type ExportFeedback = 'device' | 'archived' | 'fallback' | 'error';

export default function PregnancyReportScreen({
  navigation,
}: NativeStackScreenProps<RootStackParamList, 'PregnancyReport'>) {
  const { preferences, theme, fontStyle } = useAppSettings();
  const isEn = preferences.language === 'en';
  const title = isEn ? 'Pregnancy report' : 'Báo cáo thai kỳ';
  const [report, setReport] = useState<ReportState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [feedback, setFeedback] = useState<ExportFeedback | null>(null);
  const active = useRef(false);
  const exportInProgress = useRef(false);
  const prepared = useRef<PreparedReport | null>(null);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      try { prepared.current?.file.dispose(); } catch { /* Cache files may already be gone. */ }
      prepared.current = null;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadReport() {
      try {
        const profileId = await fetchReportProfileId();
        if (cancelled) return;
        if (!profileId) {
          setReport({ status: 'missing' });
          return;
        }

        const pdf = await previewPatientReport(profileId).catch(() => null);
        if (!cancelled) setReport({ status: 'ready', profileId, pdf });
      } catch {
        if (!cancelled) setReport({ status: 'profile-error' });
      }
    }
    void loadReport();
    return () => { cancelled = true; };
  }, [attempt]);

  const exportReport = async () => {
    if (exportInProgress.current || report.status !== 'ready') return;

    exportInProgress.current = true;
    setExporting(true);
    setFeedback(null);
    const { profileId } = report;

    try {
      let exported = prepared.current;
      if (exported?.profileId !== profileId) {
        const result = await exportPatientReport(profileId);
        if (!active.current) return;
        exported?.file.dispose();
        exported = {
          profileId,
          savedOnServer: result.savedOnServer,
          file: prepareReportPdf(result.pdf, `precare-report-${Date.now()}.pdf`),
        };
        prepared.current = exported;
      }

      const outcome = await exported.file.share(title);
      if (active.current) {
        setFeedback(outcome === 'saved' ? 'device' : exported.savedOnServer ? 'archived' : 'fallback');
      }
    } catch {
      if (active.current) setFeedback('error');
    } finally {
      exportInProgress.current = false;
      if (active.current) setExporting(false);
    }
  };

  const retry = () => {
    setReport({ status: 'loading' });
    setFeedback(null);
    setAttempt((value) => value + 1);
  };

  const status = {
    loading: isEn ? 'Loading report…' : 'Đang tải báo cáo…',
    missing: isEn ? 'Add your pregnancy details in Profile to create a report.' : 'Mẹ có thể bổ sung thông tin thai kỳ trong mục Hồ sơ để tạo báo cáo.',
    'profile-error': isEn ? 'Unable to load your pregnancy profile.' : 'Chưa thể tải hồ sơ thai kỳ.',
    ready: isEn ? 'Unable to load the PDF preview.' : 'Chưa thể tải bản xem trước PDF.',
  }[report.status];
  const canRetry = report.status === 'profile-error' || (report.status === 'ready' && !report.pdf);
  const feedbackText = feedback && {
    device: isEn ? 'PDF saved to your device.' : 'Đã lưu tệp PDF vào thiết bị.',
    archived: isEn ? 'A copy of the report was saved on the server.' : 'Đã lưu bản sao báo cáo trên hệ thống.',
    fallback: isEn ? 'The PDF is ready to save or share.' : 'PDF đã sẵn sàng để lưu hoặc chia sẻ.',
    error: isEn ? 'Unable to export the PDF. Please try again.' : 'Chưa thể xuất PDF. Mẹ vui lòng thử lại.',
  }[feedback];
  const bodyStyle = [fontStyle(15, { lineHeight: 22, min: 15 }), { color: theme.muted }];

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]}>
      <ScreenHeader title={title} onBack={() => navigation.goBack()} />
      {report.status === 'ready' && report.pdf ? (
        <ReportPdfPreview pdf={report.pdf} />
      ) : (
        <View style={styles.status} accessibilityLiveRegion="polite">
          {report.status === 'loading' && <ActivityIndicator color={theme.tealText} />}
          <Text accessibilityRole={canRetry ? 'alert' : 'text'} style={[bodyStyle, styles.centerText, canRetry && { color: theme.danger }]}>
            {status}
          </Text>
          {canRetry && (
            <Pressable
              accessibilityRole="button"
              disabled={exporting}
              onPress={retry}
              style={[styles.button, { backgroundColor: theme.tealSoft }]}
            >
              <Text style={[styles.label, fontStyle(15), { color: theme.tealText }]}>{isEn ? 'Try again' : 'Thử lại'}</Text>
            </Pressable>
          )}
        </View>
      )}
      {report.status === 'ready' && (
        <View style={[styles.footer, { backgroundColor: theme.surface, borderTopColor: theme.border }]}>
          {feedbackText && (
            <Text
              accessibilityRole={feedback === 'error' ? 'alert' : 'text'}
              accessibilityLiveRegion="polite"
              style={[bodyStyle, feedback === 'error' && { color: theme.danger }]}
            >
              {feedbackText}
            </Text>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: exporting, busy: exporting }}
            disabled={exporting}
            onPress={() => void exportReport()}
            style={[styles.button, styles.exportButton, exporting && styles.disabled]}
          >
            {exporting ? <ActivityIndicator color="#FFFFFF" /> : <Ionicons name="download-outline" size={20} color="#FFFFFF" />}
            <Text style={[styles.label, fontStyle(15, { lineHeight: 21, min: 15 }), { color: '#FFFFFF' }]}>
              {exporting ? (isEn ? 'Exporting PDF…' : 'Đang xuất PDF…') : (isEn ? 'Export PDF' : 'Xuất báo cáo PDF')}
            </Text>
          </Pressable>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  status: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  centerText: { textAlign: 'center' },
  footer: { borderTopWidth: 1, paddingHorizontal: 16, paddingVertical: 10, gap: 8 },
  button: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    gap: 8,
  },
  exportButton: { backgroundColor: '#00695F' },
  label: { flexShrink: 1, fontWeight: '600' },
  disabled: { opacity: 0.7 },
});
