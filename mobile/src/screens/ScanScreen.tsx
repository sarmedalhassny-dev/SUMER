import React, { useRef, useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation, useRoute } from "@react-navigation/native";
import { api } from "../api";
import { useApp } from "../store";
import { C, R } from "../theme";
import { Profile } from "../types";
import { Btn, Field, Txt } from "../ui";

type Purpose = "ride" | "rent" | "return";

/** Scans the QR code on a scooter (SM-xxxx) or a charging station (ST-xx), or accepts it typed in. */
export default function ScanScreen() {
  const { t, setProfile, refreshMap, errorText } = useApp();
  const nav = useNavigation<any>();
  const purpose: Purpose = (useRoute<any>().params?.purpose as Purpose) || "ride";
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const handled = useRef(false);

  const title = purpose === "ride" ? t("scan_ride") : purpose === "rent" ? t("scan_rent") : t("scan_return");

  async function submit(raw: string) {
    const value = raw.trim();
    if (!value || busy) return;
    setBusy(true);
    try {
      const path = purpose === "ride" ? "/api/me/rides/start" : purpose === "rent" ? "/api/me/chargers/rent" : "/api/me/chargers/return";
      const body = purpose === "ride" ? { scooterCode: value } : { stationCode: value };
      const p = await api<Profile>(path, { body });
      setProfile(p);
      refreshMap();
      nav.goBack();
    } catch (e) {
      Alert.alert("SUMER", errorText(e), [{ text: "OK", onPress: () => (handled.current = false) }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.night }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={{ flex: 1 }}>
        {permission?.granted ? (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={({ data }) => {
              if (handled.current) return;
              handled.current = true;
              submit(data);
            }}
          />
        ) : (
          <View style={st.noCam}>
            <Txt center color={C.muted}>{t("camera_permission")}</Txt>
            <Btn title={t("allow_camera")} onPress={requestPermission} style={{ marginTop: 14 }} />
          </View>
        )}
        <View style={[st.header, { paddingTop: insets.top + 10 }]}>
          <Pressable onPress={() => nav.goBack()} style={[st.close, { top: insets.top + 6 }]}>
            <Txt size={18} center>✕</Txt>
          </Pressable>
          <Txt weight="display" size={20} center style={{ marginTop: 44 }}>{title}</Txt>
          <Txt size={13} center color={C.muted}>{t("scan_hint")}</Txt>
        </View>
        {permission?.granted && <View style={st.frame} pointerEvents="none" />}
      </View>

      <View style={[st.manual, { paddingBottom: insets.bottom + 16 }]}>
        <Field
          label={t("enter_code")}
          value={code}
          onChangeText={setCode}
          autoCapitalize="characters"
          autoCorrect={false}
          placeholder={purpose === "ride" ? t("code_placeholder_ride") : t("code_placeholder_station")}
          onSubmitEditing={() => submit(code)}
          returnKeyType="go"
        />
        <Btn title={t("confirm")} loading={busy} disabled={!code.trim()} onPress={() => submit(code)} />
      </View>
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  header: { position: "absolute", top: 0, left: 0, right: 0, paddingHorizontal: 20, backgroundColor: "rgba(12,19,34,0.55)", paddingBottom: 14 },
  close: { position: "absolute", left: 16, width: 40, height: 40, borderRadius: 20, backgroundColor: C.night2, justifyContent: "center" },
  frame: {
    position: "absolute", alignSelf: "center", top: "32%", width: 240, height: 240, borderRadius: 28,
    borderWidth: 3, borderColor: C.gold,
  },
  noCam: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32 },
  manual: { padding: 16, gap: 12, backgroundColor: C.night2, borderTopLeftRadius: R.lg, borderTopRightRadius: R.lg },
});
