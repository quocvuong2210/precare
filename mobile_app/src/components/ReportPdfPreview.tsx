import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { fromByteArray } from 'base64-js';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { useAppSettings } from '../context/AppSettingsContext';

const FIT_ZOOM = 100;
const MAX_ZOOM = 300;
const ZOOM_STEP = 25;
const VIEWER_BASE_URL = 'https://precare-report.invalid/';
const VIEWER_SOURCE = {
  html: require('../../.expo/report-pdf-viewer.js') as string,
  baseUrl: VIEWER_BASE_URL,
};

export default function ReportPdfPreview({ pdf }: { pdf: ArrayBuffer }) {
  const { preferences, theme, fontStyle } = useAppSettings();
  const isEn = preferences.language === 'en';
  const isWeb = Platform.OS === 'web';
  const title = isEn ? 'PDF report' : 'Báo cáo PDF';
  const [webUri, setWebUri] = useState<string>();
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [zoom, setZoom] = useState(FIT_ZOOM);
  const [attempt, setAttempt] = useState(0);
  const viewer = useRef<WebView>(null);
  const openReportScript = useMemo(() => {
    if (isWeb) return undefined;
    const data = fromByteArray(new Uint8Array(pdf));
    return `(() => {
      const open = () => window.reportViewer.openReport(${JSON.stringify(data)});
      if (window.reportViewer) open();
      else window.addEventListener('precare-report-viewer-ready', open, { once: true });
    })(); true;`;
  }, [isWeb, pdf]);

  useEffect(() => {
    if (!isWeb) return;
    const url = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }));
    setWebUri(url);
    setStatus('ready');
    return () => URL.revokeObjectURL(url);
  }, [isWeb, pdf]);

  useEffect(() => {
    if (status !== 'loading') return;
    const timeout = setTimeout(() => setStatus('error'), 20_000);
    return () => clearTimeout(timeout);
  }, [status]);

  const handleMessage = ({ nativeEvent }: WebViewMessageEvent) => {
    if (nativeEvent.data === 'rendered') {
      setStatus('ready');
    } else if (nativeEvent.data === 'error') {
      setStatus('error');
    }
  };

  const retry = () => {
    setStatus('loading');
    setZoom(FIT_ZOOM);
    setAttempt((value) => value + 1);
  };

  const changeZoom = (percent: number) => {
    const next = Math.min(MAX_ZOOM, Math.max(FIT_ZOOM, percent));
    setZoom(next);
    viewer.current?.injectJavaScript(`window.reportViewer.setZoom(${next}); true;`);
  };

  const zoomButton = (
    icon: 'remove' | 'add' | 'resize-outline',
    label: string,
    percent: number,
  ) => {
    const disabled = status !== 'ready' || zoom === percent;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => changeZoom(percent)}
        style={[styles.zoomButton, { backgroundColor: theme.surfaceAlt }, disabled && styles.disabled]}
      >
        <Ionicons name={icon} size={22} color={theme.tealText} />
        {icon === 'resize-outline' && (
          <Text style={[fontStyle(15), { color: theme.tealText }]}>{isEn ? 'Fit' : 'Vừa ngang'}</Text>
        )}
      </Pressable>
    );
  };

  return (
    <View style={[styles.screen, { backgroundColor: theme.surface }]}>
      {!isWeb && (
        <View style={[styles.controls, { borderBottomColor: theme.border }]}>
          {zoomButton('remove', isEn ? 'Zoom out' : 'Thu nhỏ', Math.max(FIT_ZOOM, zoom - ZOOM_STEP))}
          <Text accessibilityLiveRegion="polite" style={[styles.zoomLabel, fontStyle(15), { color: theme.text }]}>
            {zoom}%
          </Text>
          {zoomButton('add', isEn ? 'Zoom in' : 'Phóng to', Math.min(MAX_ZOOM, zoom + ZOOM_STEP))}
          {zoomButton('resize-outline', isEn ? 'Fit to width' : 'Vừa chiều ngang', FIT_ZOOM)}
        </View>
      )}
      <View style={[styles.screen, { backgroundColor: theme.background }]}>
        {isWeb ? (
          webUri && React.createElement('iframe', { title, src: webUri, style: { width: '100%', height: '100%', border: 'none' } })
        ) : (
          <WebView
            key={attempt}
            ref={viewer}
            source={VIEWER_SOURCE}
            style={styles.screen}
            originWhitelist={['*']}
            onShouldStartLoadWithRequest={({ url }) => url === VIEWER_BASE_URL || url === 'about:blank'}
            allowFileAccess={false}
            setBuiltInZoomControls={false}
            scalesPageToFit={false}
            mixedContentMode="never"
            injectedJavaScript={openReportScript}
            onMessage={handleMessage}
            onError={() => setStatus('error')}
            onRenderProcessGone={() => setStatus('error')}
            onContentProcessDidTerminate={() => setStatus('error')}
          />
        )}
        {status !== 'ready' && (
          <View style={[styles.overlay, { backgroundColor: theme.background }]}>
            {status === 'loading' && <ActivityIndicator color={theme.tealText} />}
            <Text
              accessibilityLiveRegion="polite"
              accessibilityRole={status === 'error' ? 'alert' : 'text'}
              style={[styles.overlayText, fontStyle(15, { lineHeight: 22 }), { color: status === 'error' ? theme.danger : theme.muted }]}
            >
              {status === 'loading'
                ? (isEn ? 'Opening report…' : 'Đang mở báo cáo…')
                : (isEn ? 'Unable to display this PDF.' : 'Chưa thể hiển thị PDF.')}
            </Text>
            {status === 'error' && (
              <Pressable accessibilityRole="button" onPress={retry} style={[styles.zoomButton, { backgroundColor: theme.tealSoft }]}>
                <Text style={[fontStyle(15), { color: theme.tealText }]}>{isEn ? 'Try again' : 'Thử lại'}</Text>
              </Pressable>
            )}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 8, borderBottomWidth: 1 },
  zoomButton: { minWidth: 48, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 8, borderRadius: 10 },
  zoomLabel: { minWidth: 54, textAlign: 'center', fontVariant: ['tabular-nums'], fontWeight: '600' },
  disabled: { opacity: 0.45 },
  overlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  overlayText: { textAlign: 'center' },
});
