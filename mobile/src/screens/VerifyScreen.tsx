import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { api, ApiError, upload } from "../api";
import { compressPhoto } from "../photo";
import { useApp } from "../store";
import { C, R } from "../theme";
import { Profile } from "../types";
import { Btn, Card, Chip, Field, LargeTitle, Row, Steps, tap, Txt } from "../ui";

type DocType = "national" | "passport" | "driver";
type Shot = "front" | "back" | "selfie";

/** Luhn checksum used by every bank card network. */
function luhnOk(digits: string) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return digits.length >= 13 && digits.length <= 19 && sum % 10 === 0;
}

function brandOf(digits: string) {
  if (/^4/.test(digits)) return "visa";
  if (/^(5[1-5]|2[2-7])/.test(digits)) return "mastercard";
  if (/^(6|9)/.test(digits)) return "qicard";
  return "other";
}

/** Card → ID document → live selfie → AI result. Steps already completed are skipped. */
export default function VerifyScreen() {
  const { t, lang, profile, setProfile, errorText } = useApp();
  const nav = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState(profile?.card ? 1 : 0);

  // Card
  const [number, setNumber] = useState("");
  const [holder, setHolder] = useState(profile?.user.fullName.toUpperCase() ?? "");
  const [expiry, setExpiry] = useState("");
  const [cvv, setCvv] = useState("");
  const [cardErr, setCardErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  // Photos
  const [docType, setDocType] = useState<DocType>("national");
  const [shots, setShots] = useState<Partial<Record<Shot, string>>>({});
  const [camera, setCamera] = useState<Shot | null>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const cam = useRef<CameraView>(null);
  const [result, setResult] = useState<Profile["kyc"] | null>(null);

  useEffect(() => { if (camera && !permission?.granted) requestPermission(); }, [camera, permission, requestPermission]);

  const digits = number.replace(/\D/g, "");

  async function saveCard() {
    const errs: Record<string, string> = {};
    const m = expiry.match(/^(\d{2})\s*\/\s*(\d{2})$/);
    if (!luhnOk(digits)) errs.number = t("card_invalid");
    if (!m || Number(m[1]) < 1 || Number(m[1]) > 12) errs.expiry = t("card_expired");
    if (holder.trim().length < 3) errs.holder = t("err_required");
    if (!/^\d{3,4}$/.test(cvv)) errs.cvv = t("err_required");
    setCardErr(errs);
    if (Object.keys(errs).length) return tap("error");
    setBusy(true);
    try {
      // Only display data leaves the phone: brand, last 4 digits, expiry and name. Never the full number or CVV.
      const p = await api<Profile>("/api/me/cards", {
        body: { holder: holder.trim(), last4: digits.slice(-4), brand: brandOf(digits), expMonth: Number(m![1]), expYear: 2000 + Number(m![2]) },
      });
      setProfile(p);
      setNumber(""); setCvv("");
      tap("success");
      setStep(1);
    } catch (e) {
      setCardErr({ number: e instanceof ApiError && e.errors?.expiry ? t("card_expired") : errorText(e) });
    } finally {
      setBusy(false);
    }
  }

  async function capture() {
    if (!cam.current || !camera) return;
    const pic = await cam.current.takePictureAsync({ quality: 0.85 });
    if (!pic) return;
    const uri = await compressPhoto(pic.uri, camera === "selfie" ? 960 : 1400);
    tap("success");
    setShots((s) => ({ ...s, [camera]: uri }));
    setCamera(null);
  }

  async function submit() {
    setStep(3);
    setResult(null);
    try {
      const photos: Record<string, { uri: string; name: string }> = {
        front: { uri: shots.front!, name: "front.jpg" },
        selfie: { uri: shots.selfie!, name: "selfie.jpg" },
      };
      if (shots.back) photos.back = { uri: shots.back, name: "back.jpg" };
      const p = await upload<Profile>("/api/me/kyc", { docType }, photos);
      setProfile(p);
      setResult(p.kyc);
      tap(p.kyc?.status === "approved" ? "success" : "warning");
    } catch (e) {
      setResult({ status: "rejected", docType, reasonAr: errorText(e), reasonEn: errorText(e) });
      tap("error");
    }
  }

  const needBack = docType === "national";
  const docsReady = !!shots.front && (!needBack || !!shots.back);

  // ---------- Full-screen camera ----------
  if (camera) {
    const selfie = camera === "selfie";
    return (
      <View style={{ flex: 1, backgroundColor: "#000" }}>
        {permission?.granted ? (
          <CameraView ref={cam} style={StyleSheet.absoluteFill} facing={selfie ? "front" : "back"} />
        ) : (
          <View style={{ flex: 1, justifyContent: "center", padding: 30 }}>
            <Txt center color={C.muted}>{t("camera_permission")}</Txt>
            <Btn style={{ marginTop: 14 }} title={t("allow_camera")} onPress={requestPermission} />
          </View>
        )}
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <View style={selfie ? st.faceFrame : st.docFrame} />
        </View>
        <View style={[st.camTop, { paddingTop: insets.top + 12 }]}>
          <Txt weight="bold" size={17} center>{selfie ? t("selfie_title") : camera === "back" ? t("id_back") : docType === "passport" ? t("id_page") : t("id_front")}</Txt>
          <Txt size={13} center color={C.muted}>{selfie ? t("selfie_hint") : t("id_hint")}</Txt>
        </View>
        <View style={[st.camBottom, { paddingBottom: insets.bottom + 24 }]}>
          <Pressable onPress={() => setCamera(null)} style={st.camSide}><Txt size={15}>{t("cancel")}</Txt></Pressable>
          <Pressable onPress={capture} style={st.shutter}><View style={st.shutterIn} /></Pressable>
          <View style={st.camSide} />
        </View>
      </View>
    );
  }

  const Thumb = ({ shot, label }: { shot: Shot; label: string }) => (
    <Pressable onPress={() => setCamera(shot)} style={[st.thumb, shots[shot] ? { borderColor: C.palm } : null]}>
      {shots[shot] ? (
        <Image source={{ uri: shots[shot] }} style={StyleSheet.absoluteFill} resizeMode="cover" />
      ) : (
        <Txt size={30} center color={C.gold}>＋</Txt>
      )}
      <View style={st.thumbLabel}>
        <Txt size={12} center>{shots[shot] ? "✓ " + label : label}</Txt>
      </View>
    </Pressable>
  );

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.night }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 30, gap: 18 }} keyboardShouldPersistTaps="handled">
        <Row justify="space-between">
          <Pressable onPress={() => nav.goBack()} hitSlop={12}><Txt size={22}>✕</Txt></Pressable>
        </Row>
        <LargeTitle title={t("verify_title")} subtitle={t("verify_sub")} />
        <Steps labels={[t("step_card"), t("step_id"), t("step_selfie"), t("step_review")]} current={step} />

        {step === 0 && (
          <View style={{ gap: 14 }}>
            {/* Live card preview */}
            <View style={st.cardPreview}>
              <Row justify="space-between">
                <Txt weight="bold" size={14} color={C.night}>SUMER</Txt>
                <Txt weight="bold" size={14} color={C.night}>{brandOf(digits).toUpperCase()}</Txt>
              </Row>
              <Txt weight="display" size={21} color={C.night} style={{ letterSpacing: 2, marginTop: 30, textAlign: "left", writingDirection: "ltr" }}>
                {(digits.padEnd(16, "•").match(/.{1,4}/g) || []).join(" ")}
              </Txt>
              <Row justify="space-between" style={{ marginTop: 14 }}>
                <Txt size={12} color={C.night}>{holder || "NAME SURNAME"}</Txt>
                <Txt size={12} color={C.night}>{expiry || "MM/YY"}</Txt>
              </Row>
            </View>
            <Txt weight="bold" size={18}>{t("card_title")}</Txt>
            <Txt size={13} color={C.muted}>🔒 {t("card_sub")}</Txt>
            <Field label={t("card_number")} value={number} keyboardType="phone-pad" maxLength={23} error={cardErr.number}
              onChangeText={(v) => setNumber(v.replace(/\D/g, "").replace(/(.{4})/g, "$1 ").trim())} placeholder="0000 0000 0000 0000" />
            <Field label={t("card_holder")} value={holder} onChangeText={(v) => setHolder(v.toUpperCase())} error={cardErr.holder} autoCapitalize="characters" />
            <Row gap={12}>
              <View style={{ flex: 1 }}>
                <Field label={t("card_expiry")} value={expiry} keyboardType="phone-pad" maxLength={5} error={cardErr.expiry} placeholder="MM/YY"
                  onChangeText={(v) => { const d = v.replace(/\D/g, "").slice(0, 4); setExpiry(d.length > 2 ? d.slice(0, 2) + "/" + d.slice(2) : d); }} />
              </View>
              <View style={{ flex: 1 }}>
                <Field label={t("card_cvv")} value={cvv} keyboardType="phone-pad" maxLength={4} secureTextEntry error={cardErr.cvv} onChangeText={(v) => setCvv(v.replace(/\D/g, ""))} />
              </View>
            </Row>
            <Btn title={t("card_save")} loading={busy} onPress={saveCard} />
          </View>
        )}

        {step === 1 && (
          <View style={{ gap: 14 }}>
            <Txt weight="bold" size={18}>{t("id_title")}</Txt>
            <Txt size={13} color={C.muted}>{t("id_sub")}</Txt>
            <Row gap={8} style={{ flexWrap: "wrap" }}>
              {(["national", "passport", "driver"] as DocType[]).map((d) => (
                <Chip key={d} label={t(("doc_" + d) as any)} active={docType === d} onPress={() => { setDocType(d); setShots((s) => ({ selfie: s.selfie })); }} />
              ))}
            </Row>
            <Row gap={12}>
              <Thumb shot="front" label={docType === "passport" ? t("id_page") : t("id_front")} />
              {needBack ? <Thumb shot="back" label={t("id_back")} /> : <View style={{ flex: 1 }} />}
            </Row>
            <Btn title={t("next")} disabled={!docsReady} onPress={() => setStep(2)} />
          </View>
        )}

        {step === 2 && (
          <View style={{ gap: 14, alignItems: "stretch" }}>
            <Txt weight="bold" size={18}>{t("selfie_title")}</Txt>
            <Txt size={13} color={C.muted}>{t("selfie_sub")}</Txt>
            <Pressable onPress={() => setCamera("selfie")} style={st.selfie}>
              {shots.selfie ? <Image source={{ uri: shots.selfie }} style={StyleSheet.absoluteFill} /> : <Txt size={56} center>🙂</Txt>}
            </Pressable>
            <Btn kind="outline" title={shots.selfie ? t("retake") : t("take_photo")} onPress={() => setCamera("selfie")} />
            <Btn title={t("confirm")} disabled={!shots.selfie || !docsReady} onPress={submit} />
          </View>
        )}

        {step === 3 && (
          <Card style={{ alignItems: "center", gap: 10, paddingVertical: 34 }}>
            {!result ? (
              <>
                <ActivityIndicator size="large" color={C.gold} />
                <Txt weight="display" size={20} center style={{ marginTop: 12 }}>{t("analyzing")}</Txt>
                <Txt size={13} center color={C.muted}>{t("analyzing_sub")}</Txt>
              </>
            ) : (
              <>
                <Txt size={56} center>{result.status === "approved" ? "✅" : result.status === "review" ? "⏳" : "⚠️"}</Txt>
                <Txt weight="display" size={21} center>
                  {result.status === "approved" ? t("kyc_approved_t") : result.status === "review" ? t("kyc_review_t") : t("kyc_rejected_t")}
                </Txt>
                <Txt size={14} center color={C.muted}>{lang === "en" ? result.reasonEn : result.reasonAr}</Txt>
                {result.status === "rejected" ? (
                  <Btn style={{ alignSelf: "stretch", marginTop: 10 }} title={t("try_again")} onPress={() => { setShots({}); setStep(1); setResult(null); }} />
                ) : (
                  <Btn style={{ alignSelf: "stretch", marginTop: 10 }} title={t("done")} onPress={() => nav.goBack()} />
                )}
              </>
            )}
          </Card>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  cardPreview: { borderRadius: 18, padding: 20, backgroundColor: C.gold, aspectRatio: 1.586, justifyContent: "space-between" },
  thumb: {
    flex: 1, aspectRatio: 1.5, borderRadius: R.md, borderWidth: 1.5, borderStyle: "dashed", borderColor: "rgba(212,162,76,0.6)",
    backgroundColor: C.night2, justifyContent: "center", overflow: "hidden",
  },
  thumbLabel: { position: "absolute", left: 0, right: 0, bottom: 0, paddingVertical: 6, backgroundColor: "rgba(12,19,34,0.75)" },
  selfie: {
    alignSelf: "center", width: 200, height: 200, borderRadius: 100, overflow: "hidden", borderWidth: 3, borderColor: C.gold,
    backgroundColor: C.night2, justifyContent: "center",
  },
  docFrame: { position: "absolute", top: "30%", left: "7%", right: "7%", aspectRatio: 1.586, borderRadius: 18, borderWidth: 3, borderColor: C.gold },
  faceFrame: { position: "absolute", top: "22%", alignSelf: "center", width: 260, height: 330, borderRadius: 165, borderWidth: 3, borderColor: C.gold },
  camTop: { position: "absolute", top: 0, left: 0, right: 0, padding: 16, backgroundColor: "rgba(0,0,0,0.45)" },
  camBottom: { position: "absolute", bottom: 0, left: 0, right: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-around", paddingTop: 20, backgroundColor: "rgba(0,0,0,0.45)" },
  camSide: { width: 80, alignItems: "center" },
  shutter: { width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: "#fff", alignItems: "center", justifyContent: "center" },
  shutterIn: { width: 60, height: 60, borderRadius: 30, backgroundColor: "#fff" },
});
