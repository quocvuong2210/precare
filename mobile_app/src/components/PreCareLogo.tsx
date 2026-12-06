import { Image, StyleSheet, Text, View } from 'react-native';

import { useAppSettings } from '../context/AppSettingsContext';

export default function PreCareLogo() {
  const { theme, fontStyle } = useAppSettings();

  return (
    <View style={styles.brand}>
      <Image
        source={require('../assets/precare-icon.png')}
        style={styles.icon}
        resizeMode="contain"
      />
      <Text style={[styles.name, fontStyle(18, { min: 17, max: 22 }), { color: theme.tealText }]}>
        PreCare
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  icon: {
    width: 52,
    height: 52,
    borderRadius: 12,
  },
  name: {
    fontWeight: '700',
  },
});
