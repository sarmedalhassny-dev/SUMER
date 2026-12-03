import React from "react";
import {
  ActivityIndicator, I18nManager, Image, Pressable, StyleProp, StyleSheet, Text, TextInput, TextInputProps, TextProps, TextStyle,
  View, ViewProps, ViewStyle,
} from "react-native";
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
      onPress={onPress}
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
