import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';
import ScreenHeader from '../components/ScreenHeader';
import { useAppSettings } from '../context/AppSettingsContext';
import type { RootStackParamList } from '../navigation/AppNavigator';
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../services/notification.service';
import type { NotificationItem, NotificationType } from '../types/notification.types';

const PAGE_SIZE = 30;
const TYPE_ICONS: Record<NotificationType, keyof typeof Ionicons.glyphMap> = {
  checkup_reminder: 'calendar-outline',
  consultation_message: 'chatbubble-outline',
  new_analysis: 'pulse-outline',
  system: 'notifications-outline',
};

type Operation = 'refresh' | 'more' | 'read';

export default function NotificationsScreen({
  navigation,
}: NativeStackScreenProps<RootStackParamList, 'Notifications'>) {
  const { preferences, theme, fontStyle } = useAppSettings();
  const isEn = preferences.language === 'en';
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [operation, setOperation] = useState<Operation | null>('refresh');
  const [error, setError] = useState<Operation | null>(null);
  const inFlight = useRef(false);

  const run = useCallback(async (kind: Operation, action: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setOperation(kind);
    setError(null);
    try {
      await action();
    } catch {
      setError(kind);
    } finally {
      inFlight.current = false;
      setOperation(null);
    }
  }, []);

  const loadPage = useCallback((offset = 0) => run(offset ? 'more' : 'refresh', async () => {
    const page = await fetchNotifications(PAGE_SIZE, offset);
    setItems((previous) => {
      if (offset === 0) return page.items;
      const byId = new Map(previous.map((item) => [item.id, item]));
      page.items.forEach((item) => byId.set(item.id, item));
      return Array.from(byId.values());
    });
    setUnreadCount(page.unread_count);
    const end = offset + page.items.length;
    setNextOffset(page.items.length > 0 && end < page.total ? end : null);
  }), [run]);

  useFocusEffect(useCallback(() => {
    void loadPage();
  }, [loadPage]));

  function openNotification(item: NotificationItem) {
    void run('read', async () => {
      if (!item.is_read) {
        const updated = await markNotificationRead(item.id);
        setItems((previous) => previous.map((entry) => entry.id === updated.id ? updated : entry));
        setUnreadCount((count) => Math.max(0, count - 1));
      }
      if (item.type === 'consultation_message' && navigation.isFocused()) {
        navigation.navigate('Consultation');
      }
    });
  }

  function readAll() {
    void run('read', async () => {
      await markAllNotificationsRead();
      setItems((previous) => previous.map((item) => ({ ...item, is_read: true })));
      setUnreadCount(0);
    });
  }

  const title = isEn ? 'Notifications' : 'Thông báo';
  const refreshing = operation === 'refresh';
  const emptyLabel = error === 'refresh'
    ? (isEn ? 'Could not load notifications.' : 'Chưa tải được thông báo.')
    : (isEn ? 'No notifications yet.' : 'Bạn chưa có thông báo nào.');

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.surface }]}>
      <ScreenHeader title={title} onBack={() => navigation.goBack()} />

      {error && items.length > 0 && (
        <Text accessibilityRole="alert" style={[styles.error, fontStyle(15), { color: theme.danger, backgroundColor: theme.dangerBackground }]}>
          {error === 'read'
            ? (isEn ? 'Could not update read status. Please try again.' : 'Chưa cập nhật được trạng thái đã đọc. Bạn có thể thử lại.')
            : (isEn ? 'Could not load notifications. Please try again.' : 'Chưa tải được thông báo. Bạn có thể thử lại.')}
        </Text>
      )}

      <FlatList
        accessibilityLabel={title}
        style={{ backgroundColor: theme.background }}
        data={items}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        refreshing={refreshing}
        onRefresh={() => void loadPage()}
        ListHeaderComponent={items.length > 0 ? (
          <View style={styles.toolbar}>
            <Text style={[fontStyle(15), { color: theme.muted }]}>
              {isEn ? `${unreadCount} unread` : `${unreadCount} chưa đọc`}
            </Text>
            {unreadCount > 0 && (
              <Pressable accessibilityRole="button" disabled={operation !== null} onPress={readAll} style={styles.action}>
                <Text style={[styles.actionText, fontStyle(15), { color: operation ? theme.muted : theme.tealText }]}>
                  {isEn ? 'Mark all as read' : 'Đánh dấu tất cả đã đọc'}
                </Text>
              </Pressable>
            )}
          </View>
        ) : null}
        ListEmptyComponent={
          <View style={styles.empty}>
            {refreshing ? <ActivityIndicator accessibilityLabel={isEn ? 'Loading' : 'Đang tải'} color={theme.tealText} /> : (
              <>
                <Ionicons name="notifications-outline" size={32} color={theme.muted} />
                <Text style={[fontStyle(16), { color: theme.text }]}>{emptyLabel}</Text>
                {error === 'refresh' && (
                  <Pressable accessibilityRole="button" onPress={() => void loadPage()} style={styles.action}>
                    <Text style={[styles.actionText, fontStyle(15), { color: theme.tealText }]}>
                      {isEn ? 'Try again' : 'Thử lại'}
                    </Text>
                  </Pressable>
                )}
              </>
            )}
          </View>
        }
        ListFooterComponent={nextOffset !== null ? (
          <Pressable
            accessibilityRole="button"
            disabled={operation !== null}
            onPress={() => void loadPage(nextOffset)}
            style={styles.action}
          >
            <Text style={[styles.actionText, fontStyle(15), { color: operation ? theme.muted : theme.tealText }]}>
              {operation === 'more'
                ? (isEn ? 'Loading…' : 'Đang tải…')
                : (isEn ? 'Load more' : 'Xem thêm')}
            </Text>
          </Pressable>
        ) : null}
        renderItem={({ item }) => {
          const consultation = item.type === 'consultation_message';
          const canOpen = !item.is_read || consultation;
          const clinical = item.type === 'new_analysis';
          const itemTitle = clinical ? (isEn ? 'Pregnancy follow-up' : 'Theo dõi thai kỳ') : item.title;
          const itemContent = clinical
            ? (isEn ? 'Ask your care team to review the update at your next visit.' : 'Bạn có thể trao đổi với bác sĩ về kết quả trong lần khám tới.')
            : item.content;

          return (
            <Pressable
              accessibilityRole={canOpen ? 'button' : undefined}
              accessibilityHint={consultation
                ? (isEn ? 'Open consultation' : 'Mở tư vấn')
                : (!item.is_read ? (isEn ? 'Mark as read' : 'Đánh dấu đã đọc') : undefined)}
              disabled={!canOpen || operation !== null}
              onPress={() => openNotification(item)}
              style={[styles.card, {
                backgroundColor: item.is_read ? theme.surface : theme.tealSoft,
                borderColor: item.is_read ? theme.border : theme.tealBorder,
              }]}
            >
              <View style={[styles.itemIcon, { backgroundColor: item.is_read ? theme.tealSoft : theme.surface }]}>
                <Ionicons name={TYPE_ICONS[item.type] ?? TYPE_ICONS.system} size={20} color={theme.tealText} />
              </View>
              <View style={styles.itemText}>
                <Text style={[styles.itemTitle, fontStyle(16), { color: theme.text }]}>{itemTitle}</Text>
                <Text style={[fontStyle(15, { lineHeight: 21 }), { color: theme.textSecondary }]}>{itemContent}</Text>
                <Text style={[fontStyle(13), { color: theme.muted }]}>
                  {new Date(item.created_at).toLocaleString(isEn ? 'en-US' : 'vi-VN')}
                </Text>
              </View>
              {consultation && <Ionicons name="chevron-forward" size={16} color={theme.tealText} />}
              {!item.is_read && <View style={[styles.unreadDot, { backgroundColor: theme.tealText }]} />}
            </Pressable>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { flexGrow: 1, paddingHorizontal: 20, paddingVertical: 12, gap: 10 },
  error: { paddingHorizontal: 20, paddingVertical: 10 },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 8 },
  action: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontWeight: '700' },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 44 },
  card: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1 },
  itemIcon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  itemText: { flex: 1, gap: 5 },
  itemTitle: { fontWeight: '700' },
  unreadDot: { width: 8, height: 8, borderRadius: 4, marginTop: 6 },
});
