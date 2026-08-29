import React, { useCallback, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import * as SecureStore from 'expo-secure-store';
import { destroyAllData } from './src/db';
import {
  generateMasterKey,
  loadMasterKey,
  rotateMasterKey,
  saveMasterKey,
} from './src/crypto';

// SecureStore 键名
export const REAL_PIN_KEY = 'real_pin';
export const DURESS_PIN_KEY = 'duress_pin';

const PIN_LENGTH = 4;

// 数字键盘布局（0 放最后一行中间）
const KEYPAD: (number | 'del' | 'ok')[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 'del', 0, 'ok'];

interface AuthScreenProps {
  mode: 'setup' | 'locked';
  onUnlocked: () => void;
}

/**
 * 门禁界面：SETUP（初次设置密码）与 LOCKED（解锁）共用。
 * 极简冷淡风格，4 位密码，隐藏输入，小圆点进度 + 数字键盘。
 */
export default function AuthScreen({ mode, onUnlocked }: AuthScreenProps) {
  const [pin, setPin] = useState('');
  const [realPin, setRealPin] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const duressTriggered = useRef(false);

  const title =
    mode === 'setup'
      ? realPin === null
        ? '设置密码'
        : '设置防胁迫密码'
      : '解锁';

  const subtitle =
    mode === 'setup'
      ? realPin === null
        ? '4 位数字，用于正常解锁'
        : '4 位数字，被胁迫时输入将清空数据'
      : '请输入 4 位密码';

  const handleKey = useCallback(
    (key: number | 'del' | 'ok') => {
      setError(false);
      if (key === 'del') {
        setPin((p) => p.slice(0, -1));
        return;
      }
      if (key === 'ok') {
        if (pin.length === PIN_LENGTH) {
          if (mode === 'setup') {
            if (realPin === null) {
              setRealPin(pin);
              setPin('');
            } else {
              if (pin === realPin) {
                setError(true);
                setPin('');
                setRealPin(null);
                return;
              }
              void (async () => {
                await SecureStore.setItemAsync(REAL_PIN_KEY, realPin);
                await SecureStore.setItemAsync(DURESS_PIN_KEY, pin);
                const key = generateMasterKey();
                await saveMasterKey(key);
                await loadMasterKey();
                onUnlocked();
              })();
            }
          } else {
            void verifyUnlock(pin);
          }
        }
        return;
      }
      setPin((p) => (p.length < PIN_LENGTH ? p + String(key) : p));
    },
    [pin, realPin, mode, onUnlocked]
  );

  const verifyUnlock = useCallback(
    async (input: string) => {
      const real = await SecureStore.getItemAsync(REAL_PIN_KEY);
      const duress = await SecureStore.getItemAsync(DURESS_PIN_KEY);

      if (duress !== null && input === duress) {
        if (!duressTriggered.current) {
          duressTriggered.current = true;
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
          destroyAllData();
          await rotateMasterKey();
        }
        onUnlocked();
        return;
      }

      if (real !== null && input === real) {
        await loadMasterKey();
        onUnlocked();
        return;
      }

      setPin('');
      setError(true);
    },
    [onUnlocked]
  );

  const renderDots = () => {
    const dots = [];
    for (let i = 0; i < PIN_LENGTH; i++) {
      dots.push(
        <View
          key={i}
          style={[styles.dot, i < pin.length && styles.dotFilled, error && styles.dotError]}
        />
      );
    }
    return dots;
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.subtitle}>{subtitle}</Text>
      </View>

      <View style={styles.dotsRow}>{renderDots()}</View>

      {error ? <Text style={styles.errorText}>密码错误，请重新输入</Text> : <View style={styles.errorPlaceholder} />}

      <View style={styles.keypad}>
        {KEYPAD.map((key) => (
          <Pressable
            key={String(key)}
            style={({ pressed }) => [
              styles.key,
              pressed && styles.keyPressed,
              key === 'ok' && styles.keyOk,
            ]}
            onPress={() => handleKey(key)}
          >
            <Text style={[styles.keyText, key === 'ok' && styles.keyOkText]}>
              {key === 'del' ? '⌫' : key === 'ok' ? '确定' : key}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F9F9F7',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 32,
    paddingTop: 80,
    paddingBottom: 60,
  },
  header: {
    alignItems: 'center',
  },
  title: {
    fontSize: 32,
    fontWeight: '300',
    color: '#2C2C2C',
    letterSpacing: 4,
    marginBottom: 12,
  },
  subtitle: {
    fontSize: 14,
    color: '#8A8A84',
    textAlign: 'center',
    lineHeight: 20,
    letterSpacing: 0.5,
  },
  dotsRow: {
    flexDirection: 'row',
    marginTop: 20,
  },
  dot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#C9C9C2',
    marginHorizontal: 12,
  },
  dotFilled: {
    backgroundColor: '#002FA7',
    borderColor: '#002FA7',
  },
  dotError: {
    borderColor: '#C0392B',
    backgroundColor: '#C0392B',
  },
  errorText: {
    fontSize: 13,
    color: '#C0392B',
    height: 18,
    letterSpacing: 0.5,
  },
  errorPlaceholder: {
    height: 18,
  },
  keypad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    width: 300,
    justifyContent: 'center',
  },
  key: {
    width: 80,
    height: 80,
    margin: 10,
    borderRadius: 40,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  keyPressed: {
    backgroundColor: '#EDEDE8',
    transform: [{ scale: 0.92 }],
  },
  keyOk: {
    backgroundColor: '#002FA7',
  },
  keyText: {
    fontSize: 26,
    color: '#2C2C2C',
    fontWeight: '400',
  },
  keyOkText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
    letterSpacing: 2,
  },
});
