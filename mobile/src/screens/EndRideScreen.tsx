import React, { useRef, useState } from "react";
import { ActivityIndicator, Image, Pressable, StyleSheet, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Location from "expo-location";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { ApiError, upload } from "../api";
import { formatIqd } from "../i18n";
import { compressPhoto } from "../photo";
import { useApp } from "../store";
import { C, R } from "../theme";
import { Profile, Receipt } from "../types";
import { Btn, Card, Glass, Row, Seal, tap, Txt } from "../ui";

type Phase = "camera" | "checking" | "rejected" | "done";

/**
 * Ending a ride: take a photo of the scooter locked to a pole/tree, send it with the phone's location.
 * The server checks the service zone, then AI reviews the parking photo.
 */
export default function EndRideScreen() {
  const { t, lang, setProfile, refreshMap, errorText } = useApp();
  const nav = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const cam = useRef<CameraView>(null);
  const [phase, setPhase] = useState<Phase>("camera");
  const [photo, setPhoto] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);

  async function send(uri: string, force: boolean) {
    setPhase("checking");
    let fields: Record<string, string> = force ? { force: "true" } : {};
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status === "granted") {
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
        fields = { ...fields, lat: String(pos.coords.latitude), lng: String(pos.coords.longitude) };
      }
    } catch {
      /* the server skips the zone check without a location */
    }
    try {
      const p = await upload<Profile>("/api/me/rides/end", fields, { photo: { uri, name: "parking.jpg" } });
      setProfile(p);
      refreshMap();
      setReceipt(p.receipt ?? null);
      setPhase("done");
      tap("success");
    } catch (e) {
      tap("error");
      if (e instanceof ApiError && e.message === "parking_rejected") {
        setReason((lang === "en" ? e.data?.reasonEn : e.data?.reasonAr) || t("parking_rejected"));
      } else {
        setReason(errorText(e));
      }
      setPhase("rejected");
    }
  }

  async function capture() {
    const pic = await cam.current?.takePictureAsync({ quality: 0.85 });
    if (!pic) return;
    const uri = await compressPhoto(pic.uri, 1280);
    setPhoto(uri);
    send(uri, false);
  }

  if (phase === "done" && receipt) {
    const status = receipt.parking;
    return (
      <View style={[st.center, { paddingTop: insets.top }]}>
        <Card style={{ width: "88%", alignItems: "center", gap: 8, paddingVertical: 30 }}>
          <Seal size={70} />
          <Txt weight="display" size={22} center style={{ marginTop: 10 }}>{t("receipt_ride")}</Txt>
          <Txt size={14} center color={status === "approved" ? C.palm : C.gold}>
            {status === "approved" ? "✓ " + t("parking_ok") : "⏳ " + t("parking_review")}
            {receipt.zone ? "  ·  " + receipt.zone : ""}
          </Txt>
          {(lang === "en" ? receipt.reasonEn : receipt.reasonAr) ? (
            <Txt size={13} center color={C.muted}>{lang === "en" ? receipt.reasonEn : receipt.reasonAr}</Txt>
          ) : null}
          <Txt size={13} center color={C.muted} style={{ marginTop: 14 }}>{t("minutes_n", { n: receipt.minutes })}</Txt>
          <Txt weight="display" size={36} color={C.gold2} center>{formatIqd(receipt.costIqd, lang)}</Txt>
          <Btn style={{ alignSelf: "stretch", marginTop: 16 }} title={t("done")} onPress={() => nav.goBack()} />
        </Card>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: "#000" }}>
      {phase === "camera" && permission?.granted ? (
        <CameraView ref={cam} style={StyleSheet.absoluteFill} facing="back" />
      ) : photo ? (
        <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} resizeMode="cover" />
      ) : (
        <View style={st.center}>
          <Txt center color={C.muted}>{t("camera_permission")}</Txt>
          <Btn style={{ marginTop: 14 }} title={t("allow_camera")} onPress={requestPermission} />
        </View>
      )}

      <Glass style={[st.top, { paddingTop: insets.top + 14 }]} intensity={50}>
        <Row justify="space-between" align="flex-start" gap={12}>
          <View style={{ flex: 1 }}>
            <Txt weight="display" size={20}>{t("end_title")}</Txt>
            <Txt size={13} color={C.muted} style={{ marginTop: 4 }}>{t("end_sub")}</Txt>
          </View>
          <Pressable onPress={() => nav.goBack()} hitSlop={12}><Txt size={22}>✕</Txt></Pressable>
        </Row>
      </Glass>

      {phase === "camera" && <View pointerEvents="none" style={st.frame} />}

      {phase === "checking" && (
        <View style={st.center}>
          <Glass style={{ padding: 26, alignItems: "center", gap: 12 }}>
            <ActivityIndicator size="large" color={C.gold} />
            <Txt weight="bold" size={16} center>{t("parking_checking")}</Txt>
          </Glass>
        </View>
      )}

      <View style={[st.bottom, { paddingBottom: insets.bottom + 22 }]}>
        {phase === "camera" && (
          <Pressable onPress={capture} style={st.shutter} accessibilityLabel={t("end_capture")}>
            <View style={st.shutterIn} />
          </Pressable>
        )}
        {phase === "rejected" && (
          <Glass style={{ padding: 18, gap: 10, alignSelf: "stretch" }}>
            <Txt weight="bold" size={17} color={C.danger}>⚠️ {t("parking_rejected")}</Txt>
            <Txt size={14}>{reason}</Txt>
            <Btn title={t("retake")} onPress={() => { setPhoto(null); setPhase("camera"); }} />
            {photo ? <Btn kind="outline" small title={t("submit_review")} onPress={() => send(photo, true)} /> : null}
          </Glass>
        )}
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: C.night, padding: 24, position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  top: { position: "absolute", top: 0, left: 0, right: 0, padding: 18, borderRadius: 0, borderWidth: 0 },
  frame: { position: "absolute", top: "26%", left: "10%", right: "10%", bottom: "24%", borderRadius: R.lg, borderWidth: 3, borderColor: C.gold },
  bottom: { position: "absolute", left: 16, right: 16, bottom: 0, alignItems: "center" },
  shutter: { width: 78, height: 78, borderRadius: 39, borderWidth: 4, borderColor: "#fff", alignItems: "center", justifyContent: "center" },
  shutterIn: { width: 62, height: 62, borderRadius: 31, backgroundColor: C.gold },
});
