import React from "react";
import {
  ActivityIndicator, I18nManager, Image, Pressable, StyleProp, StyleSheet, Text, TextInput, TextInputProps, TextProps, TextStyle,
  View, ViewProps, ViewStyle,
} from "react-native";
import { BlurView } from "expo-blur";
import * as Haptics from "expo-haptics";
import { useApp } from "./store";
import { C, F, R } from "./theme";

/** Text that aligns to the reading direction of the chosen language. */
export function Txt({ style, weight, size, color, center, ...rest }: TextProps & {
  weight?: "body" | "medium" | "bold" | "display";
  size?: number;
  color?: string;
  center?: boolean;
}) {
  const { rtl, flip } = useApp();
  const fontFamily = weight === "display" ? F.display : weight === "bold" ? F.bold : weight === "medium" ? F.medium : F.body;
  const align: TextStyle["textAlign"] = center ? "center" : flip ? "right" : "left";
  return (
    <Text
      {...rest}
      style={[
        { fontFamily, color: color ?? C.text, fontSize: size ?? 15, textAlign: align, writingDirection: rtl ? "rtl" : "ltr" },
        style,
      ]}
    />
  );
}

/** A horizontal row that follows the reading direction. */
export function Row({ style, gap, align, justify, ...rest }: ViewProps & {
  gap?: number;
  align?: ViewStyle["alignItems"];
  justify?: ViewStyle["justifyContent"];
}) {
  const { flip } = useApp();
  return (
    <View
      {...rest}
      style={[{ flexDirection: flip ? "row-reverse" : "row", gap, alignItems: align ?? "center", justifyContent: justify }, style]}
    />
  );
}

/** Light haptic tick, used on every primary action (silently ignored where unsupported). */
export function tap(kind: "light" | "success" | "warning" | "error" = "light") {
  if (kind === "light") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  else Haptics.notificationAsync(
    kind === "success" ? Haptics.NotificationFeedbackType.Success
      : kind === "warning" ? Haptics.NotificationFeedbackType.Warning
      : Haptics.NotificationFeedbackType.Error
  ).catch(() => {});
}

/** Frosted-glass surface in the style of iOS materials. */
export function Glass({ style, children, intensity = 40, ...rest }: ViewProps & { intensity?: number }) {
  return (
    <View {...rest} style={[{ overflow: "hidden", borderRadius: R.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: "rgba(255,255,255,0.16)" }, style]}>
      <BlurView intensity={intensity} tint="dark" style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(12,19,34,0.55)" }]} />
      {children}
    </View>
  );
}

/** iOS-style large navigation title. */
export function LargeTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <View style={{ marginBottom: 6 }}>
      <Txt weight="display" size={32} style={{ letterSpacing: -0.5 }}>{title}</Txt>
      {subtitle ? <Txt size={14} color={C.muted}>{subtitle}</Txt> : null}
    </View>
  );
}

/** Inset grouped list (iOS Settings style). */
export function Group({ title, children, footer }: { title?: string; children: React.ReactNode; footer?: string }) {
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={{ gap: 6 }}>
      {title ? <Txt size={12} color={C.muted} style={{ paddingHorizontal: 16, letterSpacing: 0.4 }}>{title}</Txt> : null}
      <View style={{ backgroundColor: C.card, borderRadius: 14, overflow: "hidden" }}>
        {items.map((child, i) => (
          <View key={i}>
            {child}
            {i < items.length - 1 ? <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: C.line, marginHorizontal: 16 }} /> : null}
          </View>
        ))}
      </View>
      {footer ? <Txt size={12} color={C.muted} style={{ paddingHorizontal: 16 }}>{footer}</Txt> : null}
    </View>
  );
}

export function ListItem({ icon, iconBg, label, value, onPress, danger }: {
  icon: string;
  iconBg?: string;
  label: string;
  value?: string;
  onPress?: () => void;
  danger?: boolean;
}) {
  const { flip } = useApp();
  return (
    <Pressable
      onPress={onPress ? () => { tap(); onPress(); } : undefined}
      style={({ pressed }) => [{ paddingHorizontal: 14, paddingVertical: 12, backgroundColor: pressed && onPress ? "rgba(255,255,255,0.05)" : "transparent" }]}
    >
      <Row gap={12}>
        <View style={{ width: 30, height: 30, borderRadius: 8, backgroundColor: iconBg ?? C.night3, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontSize: 15 }}>{icon}</Text>
        </View>
        <Txt size={15} style={{ flex: 1 }} color={danger ? C.danger : C.text}>{label}</Txt>
        {value ? <Txt size={14} color={C.muted}>{value}</Txt> : null}
        {onPress ? <Txt size={18} color="rgba(244,239,228,0.3)">{flip ? "‹" : "›"}</Txt> : null}
      </Row>
    </Pressable>
  );
}

/** Numbered progress dots for multi-step flows. */
export function Steps({ labels, current }: { labels: string[]; current: number }) {
  return (
    <Row gap={6} justify="center">
      {labels.map((l, i) => (
        <Row key={l} gap={6}>
          <View style={{
            width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center",
            backgroundColor: i < current ? C.palm : i === current ? C.gold : C.night3,
          }}>
            <Text style={{ color: i <= current ? C.night : C.muted, fontFamily: F.bold, fontSize: 12 }}>{i < current ? "✓" : i + 1}</Text>
          </View>
          <Txt size={11} color={i === current ? C.text : C.muted}>{l}</Txt>
          {i < labels.length - 1 ? <View style={{ width: 14, height: 1, backgroundColor: C.line }} /> : null}
        </Row>
      ))}
    </Row>
  );
}

export function Btn({ title, onPress, kind = "gold", loading, disabled, icon, style, small }: {
  title: string;
  onPress?: () => void;
  kind?: "gold" | "dark" | "outline" | "danger" | "green";
  loading?: boolean;
  disabled?: boolean;
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  small?: boolean;
}) {
  const bg = { gold: C.gold, dark: C.night3, outline: "transparent", danger: C.danger, green: C.palm }[kind];
  const fg = kind === "gold" || kind === "green" ? C.night : C.white;
  return (
    <Pressable
      onPress={onPress ? () => { tap(); onPress(); } : undefined}
      disabled={disabled || loading}
      style={({ pressed }) => [
        s.btn,
        small && { paddingVertical: 10, paddingHorizontal: 16 },
        { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] },
        kind === "outline" && { borderWidth: 1, borderColor: "rgba(212,162,76,0.55)" },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <Row gap={8} justify="center">
          {icon}
          <Text style={{ color: fg, fontFamily: F.bold, fontSize: small ? 14 : 16 }}>{title}</Text>
        </Row>
      )}
    </Pressable>
  );
}

export function Card({ style, ...rest }: ViewProps) {
  return <View {...rest} style={[s.card, style]} />;
}

export function Field({ label, error, style, ...rest }: TextInputProps & { label: string; error?: string }) {
  const { rtl } = useApp();
  // Emails, phone numbers and passwords are typed left-to-right; the rest follow the language.
  const ltrField = rest.keyboardType === "email-address" || rest.keyboardType === "phone-pad" || !!rest.secureTextEntry;
  const wantRight = rtl && !ltrField;
  // React Native swaps left/right when the device itself runs right-to-left.
  const textAlign = wantRight !== I18nManager.isRTL ? "right" : "left";
  return (
    <View style={{ gap: 6 }}>
      <Txt size={13} color={C.muted}>{label}</Txt>
      <TextInput
        placeholderTextColor="rgba(244,239,228,0.35)"
        {...rest}
        style={[
          s.input,
          { textAlign },
          error ? { borderColor: C.danger } : null,
          style,
        ]}
      />
      {error ? <Txt size={12} color={C.danger}>{error}</Txt> : null}
    </View>
  );
}

export function Chip({ label, active, onPress }: { label: string; active?: boolean; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, active && { backgroundColor: C.gold, borderColor: C.gold }]}>
      <Text style={{ fontFamily: F.medium, fontSize: 13, color: active ? C.night : C.text }}>{label}</Text>
    </Pressable>
  );
}

export function Seal({ size = 44 }: { size?: number }) {
  return <Image source={require("../assets/seal.png")} style={{ width: size, height: size }} />;
}

export function Wordmark({ width = 120 }: { width?: number }) {
  return <Image source={require("../assets/wordmark.png")} style={{ width, height: width * (162 / 940) }} resizeMode="contain" />;
}

export function Divider() {
  return <View style={{ height: 1, backgroundColor: C.line, marginVertical: 12 }} />;
}

export const s = StyleSheet.create({
  btn: {
    paddingVertical: 15,
    paddingHorizontal: 22,
    borderRadius: R.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    backgroundColor: C.card,
    borderRadius: R.lg,
    padding: 18,
    borderWidth: 1,
    borderColor: C.line,
  },
  input: {
    backgroundColor: C.night2,
    borderRadius: R.md,
    borderWidth: 1,
    borderColor: C.line,
    paddingHorizontal: 16,
    paddingVertical: 13,
    color: C.text,
    fontFamily: F.body,
    fontSize: 16,
  },
  chip: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: R.pill,
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: "rgba(19,29,51,0.92)",
  },
});
